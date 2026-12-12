// A minimal Metal host for mind_face (Objective-C++, macOS).
//
// Window mode (default): an MTKView over a teal background; every frame the face advances, the
// rectangle that changed is copied into a per-frame staging buffer and blitted into the MTLTexture in the
// frame's own command buffer, and a quad draws it with premultiplied-alpha blending (One, OneMinusSourceAlpha). A demo cycles through every feature by
// itself; keys take over:
//   1-6 state (idle, listening, thinking, speaking, sleeping, error)   e next expression
//   t   talk from a fake audio level      w say words     b blink       s spin
//   m   motion blur off / 4 / 8           a demo on/off   the mouse: look at it
//
// Headless mode: metal_example --frames N --dump out.png [--size S] [--blur B]
//   advances N frames, uploads the face exactly as the window does, reads the texture back and checks
//   it against the CPU buffer (byte for byte), writes out.png (straight alpha), then draws the quad
//   off-screen over the background, checks it against the same blend done on the CPU and writes
//   out_over.png. No window is opened. Exit status 0 when both checks pass.

#import <Cocoa/Cocoa.h>
#import <Metal/Metal.h>
#import <MetalKit/MetalKit.h>
#import <QuartzCore/QuartzCore.h>

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <string>
#include <vector>

#include "mind_face.h"
#include "png_rgba.h"

// The background the face sits on (sRGB-encoded, like the face's own values).
static const double kBackground[3] = {0.11, 0.42, 0.40};

static const char *kShaders = R"(
#include <metal_stdlib>
using namespace metal;

struct Quad { float4 rect; };   // x0, y0, x1, y1 in normalised device coordinates
struct Varyings { float4 position [[position]]; float2 uv; };

vertex Varyings quad_vertex(uint vid [[vertex_id]], constant Quad &quad [[buffer(0)]]) {
    float2 corner = float2(vid & 1, vid >> 1);          // a triangle strip: (0,0) (1,0) (0,1) (1,1)
    Varyings out;
    out.position = float4(mix(quad.rect.xy, quad.rect.zw, corner), 0, 1);
    out.uv = float2(corner.x, 1 - corner.y);             // the face's rows go top to bottom
    return out;
}

fragment float4 quad_fragment(Varyings in [[stage_in]], texture2d<float> face [[texture(0)]],
                              sampler smp [[sampler(0)]]) {
    return face.sample(smp, in.uv);                      // premultiplied: blended with One, 1 - srcAlpha
}
)";

// ── The Metal pieces both modes share ───────────────────────────────────────────────────────────

struct Renderer {
    id<MTLDevice> device;
    id<MTLCommandQueue> queue;
    id<MTLRenderPipelineState> pipeline;
    id<MTLSamplerState> sampler;
    id<MTLTexture> faceTexture;
    // Never write a texture the GPU may still read: replaceRegion is not ordered with the GPU's reads of
    // earlier frames. The CPU writes one of kFramesInFlight staging buffers instead (a slot is free again
    // when the command buffer that used it completes) and a blit copies it into the texture in order.
    static const int kFramesInFlight = 3;
    id<MTLBuffer> staging[3];
    dispatch_semaphore_t freeSlots;
    int ring = 0;

    bool init(id<MTLDevice> dev, MTLPixelFormat targetFormat, bool nearest) {
        device = dev;
        queue = [device newCommandQueue];
        NSError *error = nil;
        id<MTLLibrary> library = [device newLibraryWithSource:@(kShaders) options:nil error:&error];
        if (!library) {
            fprintf(stderr, "shader: %s\n", error.localizedDescription.UTF8String);
            return false;
        }
        MTLRenderPipelineDescriptor *pd = [MTLRenderPipelineDescriptor new];
        pd.vertexFunction = [library newFunctionWithName:@"quad_vertex"];
        pd.fragmentFunction = [library newFunctionWithName:@"quad_fragment"];
        MTLRenderPipelineColorAttachmentDescriptor *ca = pd.colorAttachments[0];
        ca.pixelFormat = targetFormat;
        ca.blendingEnabled = YES; // premultiplied alpha
        ca.sourceRGBBlendFactor = MTLBlendFactorOne;
        ca.sourceAlphaBlendFactor = MTLBlendFactorOne;
        ca.destinationRGBBlendFactor = MTLBlendFactorOneMinusSourceAlpha;
        ca.destinationAlphaBlendFactor = MTLBlendFactorOneMinusSourceAlpha;
        pipeline = [device newRenderPipelineStateWithDescriptor:pd error:&error];
        if (!pipeline) {
            fprintf(stderr, "pipeline: %s\n", error.localizedDescription.UTF8String);
            return false;
        }
        MTLSamplerDescriptor *sd = [MTLSamplerDescriptor new];
        sd.minFilter = sd.magFilter = nearest ? MTLSamplerMinMagFilterNearest : MTLSamplerMinMagFilterLinear;
        sd.sAddressMode = sd.tAddressMode = MTLSamplerAddressModeClampToZero;
        sampler = [device newSamplerStateWithDescriptor:sd];
        return true;
    }

    // The face's texture: RGBA8Unorm, premultiplied, the same size as the face.
    void makeFaceTexture(const mind_face *face) {
        MTLTextureDescriptor *td = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatRGBA8Unorm
                                                                                      width:mind_face_width(face)
                                                                                     height:mind_face_height(face)
                                                                                  mipmapped:NO];
        td.usage = MTLTextureUsageShaderRead;
        faceTexture = [device newTextureWithDescriptor:td];
        const NSUInteger bytes = (NSUInteger)mind_face_row_bytes(face) * mind_face_height(face);
        for (int i = 0; i < kFramesInFlight; i++)
            staging[i] = [device newBufferWithLength:bytes options:MTLResourceStorageModeShared];
        freeSlots = dispatch_semaphore_create(kFramesInFlight);
    }

    // Waits until every slot is free again: call before the renderer goes away, so no completion handler
    // is still to signal (a semaphore released below its initial value is a libdispatch error).
    void drain() {
        if (!freeSlots) return;
        for (int i = 0; i < kFramesInFlight; i++) dispatch_semaphore_wait(freeSlots, DISPATCH_TIME_FOREVER);
        for (int i = 0; i < kFramesInFlight; i++) dispatch_semaphore_signal(freeSlots);
    }

    // Encodes the upload of what the last advance changed (all of it the first time) into `cb`, ahead of
    // the draw that samples the texture. `cb` must be committed afterwards. Returns whether anything was
    // encoded.
    bool upload(const mind_face *face, bool whole, id<MTLCommandBuffer> cb) {
        int x = 0, y = 0, w = mind_face_width(face), h = mind_face_height(face);
        if (!whole && !mind_face_dirty_rect(face, &x, &y, &w, &h)) return false;
        dispatch_semaphore_wait(freeSlots, DISPATCH_TIME_FOREVER);
        id<MTLBuffer> slot = staging[ring];
        ring = (ring + 1) % kFramesInFlight;
        const size_t rowBytes = mind_face_row_bytes(face), packed = (size_t)w * 4;
        const uint8_t *first = mind_face_pixels(face) + (size_t)y * rowBytes + (size_t)x * 4;
        uint8_t *dst = (uint8_t *)slot.contents;
        for (int row = 0; row < h; row++) memcpy(dst + (size_t)row * packed, first + (size_t)row * rowBytes, packed);
        dispatch_semaphore_t slots = freeSlots;
        [cb addCompletedHandler:^(id<MTLCommandBuffer>) { dispatch_semaphore_signal(slots); }];
        id<MTLBlitCommandEncoder> blit = [cb blitCommandEncoder];
        [blit copyFromBuffer:slot sourceOffset:0 sourceBytesPerRow:packed sourceBytesPerImage:packed * h
                  sourceSize:MTLSizeMake(w, h, 1) toTexture:faceTexture destinationSlice:0 destinationLevel:0
           destinationOrigin:MTLOriginMake(x, y, 0)];
        [blit endEncoding];
        return true;
    }

    void drawQuad(id<MTLRenderCommandEncoder> enc, const float rect[4]) {
        [enc setRenderPipelineState:pipeline];
        [enc setVertexBytes:rect length:sizeof(float) * 4 atIndex:0];
        [enc setFragmentTexture:faceTexture atIndex:0];
        [enc setFragmentSamplerState:sampler atIndex:0];
        [enc drawPrimitives:MTLPrimitiveTypeTriangleStrip vertexStart:0 vertexCount:4];
    }
};

// Reads a texture back into memory (a blit makes a managed texture's GPU copy visible first).
static std::vector<uint8_t> readBack(Renderer &r, id<MTLTexture> tex) {
    if (tex.storageMode == MTLStorageModeManaged) {
        id<MTLCommandBuffer> cb = [r.queue commandBuffer];
        id<MTLBlitCommandEncoder> blit = [cb blitCommandEncoder];
        [blit synchronizeResource:tex];
        [blit endEncoding];
        [cb commit];
        [cb waitUntilCompleted];
    }
    std::vector<uint8_t> out((size_t)tex.width * tex.height * 4);
    [tex getBytes:out.data() bytesPerRow:tex.width * 4 fromRegion:MTLRegionMake2D(0, 0, tex.width, tex.height)
      mipmapLevel:0];
    return out;
}

// ── Headless ───────────────────────────────────────────────────────────────────────────────────

// The same little story the PNG example tells, by frame.
static void story(mind_face *face, int i) {
    if (i == 5) mind_face_set_state(face, MIND_FACE_LISTENING);
    if (i == 25) mind_face_set_state(face, MIND_FACE_SPEAKING);
    if (i >= 28 && i < 60) mind_face_set_level(face, (float)((i * 7) % 10) / 10.0f);
    if (i == 60) mind_face_set_level(face, -1);
    if (i == 62) mind_face_set_expression(face, "^_^");
    if (i == 75) mind_face_look_at(face, 0.7f, -0.2f);
}

static int headless(int frames, const std::string &dump, int size, int blur) {
    id<MTLDevice> device = MTLCreateSystemDefaultDevice();
    if (!device) {
        fprintf(stderr, "no Metal device\n");
        return 1;
    }
    Renderer r;
    if (!r.init(device, MTLPixelFormatRGBA8Unorm, true)) return 1;
    mind_face_config config = mind_face_default_config();
    config.size = size;
    config.motion_blur = blur;
    config.seed = 2026;
    config.state = MIND_FACE_SLEEPING;
    mind_face *face = mind_face_create(&config);
    if (!face) {
        fprintf(stderr, "mind_face_create failed\n");
        return 1;
    }
    r.makeFaceTexture(face);
    // the frame loop, as the window's: advance, then upload what changed
    for (int i = 0; i < frames; i++) {
        story(face, i);
        if (mind_face_advance(face, 1000.0f / 30.0f) || i == 0) {
            id<MTLCommandBuffer> upload = [r.queue commandBuffer];
            r.upload(face, i == 0, upload);
            [upload commit];
            [upload waitUntilCompleted];
        }
    }
    const int w = mind_face_width(face), h = mind_face_height(face);
    const uint8_t *cpu = mind_face_pixels(face);

    // 1. the texture, read back: the very bytes of the CPU buffer
    std::vector<uint8_t> tex = readBack(r, r.faceTexture);
    long differ = 0;
    for (int y = 0; y < h; y++)
        differ += memcmp(tex.data() + (size_t)y * w * 4, cpu + (size_t)y * mind_face_row_bytes(face), (size_t)w * 4) != 0;
    printf("texture read back: %s (%ld of %d rows differ)\n", differ ? "DIFFERENT" : "identical to the CPU buffer", differ, h);
    if (png_write_rgba(dump.c_str(), tex.data(), w, h, (size_t)w * 4, 1)) {
        fprintf(stderr, "cannot write %s\n", dump.c_str());
        return 1;
    }

    // 2. the quad over the background, off-screen, pixel for pixel (nearest, 1:1)
    MTLTextureDescriptor *td = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatRGBA8Unorm
                                                                                  width:w height:h mipmapped:NO];
    td.usage = MTLTextureUsageRenderTarget;
    id<MTLTexture> target = [device newTextureWithDescriptor:td];
    MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
    pass.colorAttachments[0].texture = target;
    pass.colorAttachments[0].loadAction = MTLLoadActionClear;
    pass.colorAttachments[0].storeAction = MTLStoreActionStore;
    pass.colorAttachments[0].clearColor = MTLClearColorMake(kBackground[0], kBackground[1], kBackground[2], 1);
    id<MTLCommandBuffer> cb = [r.queue commandBuffer];
    id<MTLRenderCommandEncoder> enc = [cb renderCommandEncoderWithDescriptor:pass];
    const float full[4] = {-1, -1, 1, 1};
    r.drawQuad(enc, full);
    [enc endEncoding];
    [cb commit];
    [cb waitUntilCompleted];
    std::vector<uint8_t> over = readBack(r, target);
    int worst = 0;
    for (int i = 0; i < w * h; i++) {
        const uint8_t *p = cpu + (size_t)(i / w) * mind_face_row_bytes(face) + (size_t)(i % w) * 4;
        for (int k = 0; k < 3; k++) {
            const int bg = (int)lround(kBackground[k] * 255);
            const int expect = p[k] + (bg * (255 - p[3]) + 127) / 255;
            const int d = std::abs(expect - over[(size_t)i * 4 + k]);
            if (d > worst) worst = d;
        }
    }
    printf("quad over the background: worst difference from the CPU blend %d level(s)\n", worst);
    std::string overPath = dump;
    const size_t dot = overPath.rfind(".png");
    overPath = (dot == std::string::npos ? overPath : overPath.substr(0, dot)) + "_over.png";
    png_write_rgba(overPath.c_str(), over.data(), w, h, (size_t)w * 4, 0);
    printf("wrote %s and %s (%d x %d, %d frames, blur %d)\n", dump.c_str(), overPath.c_str(), w, h, frames, blur);
    r.drain();
    mind_face_destroy(face);
    return differ == 0 && worst <= 1 ? 0 : 1;
}

// ── Window ─────────────────────────────────────────────────────────────────────────────────────

@interface FaceView : MTKView
@property(nonatomic) mind_face *face;
@property(nonatomic) BOOL demo;
@property(nonatomic) int expression;
@property(nonatomic) int talking; // 0 no, 1 a fake level, 2 babble
@property(nonatomic) BOOL spinning;
@property(nonatomic) int blur;
@end

@implementation FaceView {
    Renderer _r;
    double _last, _demoClock;
    int _demoStep;
    bool _uploaded;
}

- (instancetype)initWithFrame:(NSRect)frame size:(int)size {
    id<MTLDevice> device = MTLCreateSystemDefaultDevice();
    self = [super initWithFrame:frame device:device];
    if (!self) return nil;
    self.colorPixelFormat = MTLPixelFormatBGRA8Unorm; // not _sRGB: blend in the face's own (sRGB) space
    self.clearColor = MTLClearColorMake(kBackground[0], kBackground[1], kBackground[2], 1);
    self.preferredFramesPerSecond = 60;
    if (!_r.init(device, self.colorPixelFormat, false)) return nil;
    mind_face_config config = mind_face_default_config();
    config.size = size;
    config.seed = (uint32_t)time(nullptr);
    _face = mind_face_create(&config);
    if (!_face) return nil;
    _r.makeFaceTexture(_face);
    _demo = YES;
    _last = CACurrentMediaTime();
    return self;
}

- (void)dealloc {
    _r.drain();
    mind_face_destroy(_face);
}

- (BOOL)acceptsFirstResponder {
    return YES;
}

- (void)nextExpression {
    const char *name = nullptr;
    const char *glyph = mind_face_expression(_expression % mind_face_expression_count(), &name);
    _expression++;
    mind_face_set_expression(_face, glyph);
    printf("expression %s %s\n", name, glyph);
}

- (void)setTalk:(int)mode {
    _talking = mode;
    mind_face_babble(_face, mode == 2);
    if (mode != 1) mind_face_set_level(_face, -1);
    if (mode) mind_face_set_state(_face, MIND_FACE_SPEAKING);
}

// The demo: a step every 3 s, through every feature.
- (void)demoTick:(double)dt {
    _demoClock += dt;
    if (_demoClock < 3.0) return;
    _demoClock = 0;
    switch (_demoStep++ % 10) {
    case 0: [self setTalk:0]; mind_face_set_state(_face, MIND_FACE_LISTENING); break;
    case 1: mind_face_set_state(_face, MIND_FACE_THINKING); break;
    case 2: [self setTalk:1]; break;
    case 3: [self setTalk:2]; break;
    case 4: [self setTalk:0]; mind_face_say(_face, "hello", "hello"); break;
    case 5: mind_face_set_state(_face, MIND_FACE_IDLE); [self nextExpression]; break;
    case 6: mind_face_set_spin(_face, 1); break;
    case 7: mind_face_set_spin(_face, 0); mind_face_set_state(_face, MIND_FACE_SLEEPING); break;
    case 8: mind_face_set_state(_face, MIND_FACE_ERROR); break;
    case 9: mind_face_set_state(_face, MIND_FACE_IDLE); mind_face_blink(_face); break;
    }
}

- (void)keyDown:(NSEvent *)event {
    const unichar c = event.charactersIgnoringModifiers.length ? [event.charactersIgnoringModifiers characterAtIndex:0] : 0;
    if (c != 'a') _demo = NO;
    if (c >= '1' && c <= '6') mind_face_set_state(_face, (mind_face_state)(c - '1'));
    else if (c == 'e') [self nextExpression];
    else if (c == 't') [self setTalk:_talking == 1 ? 0 : 1];
    else if (c == 'w') { [self setTalk:0]; mind_face_say(_face, "hola", "hola"); }
    else if (c == 'b') mind_face_blink(_face);
    else if (c == 's') mind_face_set_spin(_face, _spinning = !_spinning);
    else if (c == 'm') { _blur = _blur == 0 ? 4 : _blur == 4 ? 8 : 0; mind_face_set_motion_blur(_face, _blur); }
    else if (c == 'a') _demo = !_demo;
    else [super keyDown:event];
}

- (void)mouseMoved:(NSEvent *)event {
    const NSPoint p = [self convertPoint:event.locationInWindow fromView:nil];
    const NSSize s = self.bounds.size;
    mind_face_look_at(_face, (float)(p.x / s.width * 2 - 1), (float)(1 - p.y / s.height * 2));
}

- (void)drawRect:(NSRect)dirtyRect {
    const double now = CACurrentMediaTime(), dt = now - _last;
    _last = now;
    if (_demo) [self demoTick:dt];
    if (_talking == 1) mind_face_set_level(_face, 0.5f + 0.5f * (float)std::sin(now * 17) * (float)std::sin(now * 5.3));
    id<MTLCommandBuffer> cb = [_r.queue commandBuffer];
    if (mind_face_advance(_face, (float)(dt * 1000)) || !_uploaded) {
        _r.upload(_face, !_uploaded, cb); // the copy runs in this command buffer, before the draw
        _uploaded = true;
    }
    MTLRenderPassDescriptor *pass = self.currentRenderPassDescriptor;
    id<CAMetalDrawable> drawable = self.currentDrawable;
    if (!pass || !drawable) {
        [cb commit]; // the upload still has to run, and its slot to be given back
        return;
    }
    id<MTLRenderCommandEncoder> enc = [cb renderCommandEncoderWithDescriptor:pass];
    // a square quad, 80% of the shorter side, centred
    const CGSize s = self.drawableSize;
    const float side = 0.8f * (float)std::fmin(s.width, s.height);
    const float hx = side / (float)s.width, hy = side / (float)s.height;
    const float rect[4] = {-hx, -hy, hx, hy};
    _r.drawQuad(enc, rect);
    [enc endEncoding];
    [cb presentDrawable:drawable];
    [cb commit];
}
@end

static int windowed(int size) {
    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        app.activationPolicy = NSApplicationActivationPolicyRegular;
        NSRect frame = NSMakeRect(0, 0, 640, 640);
        NSWindow *window = [[NSWindow alloc]
            initWithContentRect:frame
                      styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskResizable
                        backing:NSBackingStoreBuffered
                          defer:NO];
        window.title = @"mind_face";
        window.acceptsMouseMovedEvents = YES;
        FaceView *view = [[FaceView alloc] initWithFrame:frame size:size];
        if (!view) {
            fprintf(stderr, "no Metal device, or mind_face_create failed\n");
            return 1;
        }
        window.contentView = view;
        [window makeFirstResponder:view];
        [window center];
        [window makeKeyAndOrderFront:nil];
        [[NSNotificationCenter defaultCenter] addObserverForName:NSWindowWillCloseNotification
                                                          object:window
                                                           queue:nil
                                                      usingBlock:^(NSNotification *) { [app terminate:nil]; }];
        [app activateIgnoringOtherApps:YES];
        [app run];
    }
    return 0;
}

int main(int argc, char **argv) {
    int frames = -1, size = 512, blur = 0;
    std::string dump;
    for (int i = 1; i < argc; i++) {
        const std::string a = argv[i];
        const bool more = i + 1 < argc;
        if (a == "--frames" && more) frames = atoi(argv[++i]);
        else if (a == "--dump" && more) dump = argv[++i];
        else if (a == "--size" && more) size = atoi(argv[++i]);
        else if (a == "--blur" && more) blur = atoi(argv[++i]);
        else {
            fprintf(stderr, "usage: %s [--size S] [--blur B] [--frames N --dump out.png]\n", argv[0]);
            return 2;
        }
    }
    if (frames >= 0 || !dump.empty()) {
        if (frames < 1 || dump.empty()) {
            fprintf(stderr, "headless mode needs both --frames N (N >= 1) and --dump out.png\n");
            return 2;
        }
        @autoreleasepool {
            return headless(frames, dump, size, blur);
        }
    }
    return windowed(size);
}
