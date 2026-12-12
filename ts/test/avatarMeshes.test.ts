import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AVATAR_SHAPES, type AvatarShapeId } from '../src/core/avatarShapes.js';
import type { AvatarMeshData, AvatarTopologyData } from '../src/avatar/meshCodec.js';
import { AVATAR_MESH_IMPORTERS, MESH_RETRY_MAX_MS, MESH_RETRY_MS, createAvatarMeshLoader } from '../src/avatar/meshes.js';
import { createAvatarMeshLoader as createPickedMeshLoader } from '../src/avatar/meshLoader.js';
import { MESH as BOLA } from '../src/avatar/meshes/bola.js';
import { MESH as NUBE } from '../src/avatar/meshes/nube.js';
import { TOPOLOGY } from '../src/avatar/meshes/topology.js';

/*
 * Lazy per-shape meshes (docs/design.md): a page fetches only the meshes it draws, each once, the
 * shared triangles once with the first; a failed fetch is tried again on the next ask.
 */

type Importers = Parameters<typeof createAvatarMeshLoader>[0];

/** Importers that count their calls; only bola and nube are real, any other one fails the test. */
function counted(fail: Partial<Record<AvatarShapeId, number>> = {}) {
  const calls: Partial<Record<AvatarShapeId, number>> = {};
  const failures = { ...fail };
  const meshes: Partial<Record<AvatarShapeId, AvatarMeshData>> = { bola: BOLA, nube: NUBE };
  const importers = Object.fromEntries(AVATAR_SHAPES.map((id) => [id, async () => {
    calls[id] = (calls[id] ?? 0) + 1;
    if ((failures[id] ?? 0) > 0) { failures[id]! -= 1; throw new Error(`network: ${id}`); }
    const mesh = meshes[id];
    if (!mesh) throw new Error(`unexpected fetch of ${id}`);
    return { MESH: mesh };
  }])) as unknown as NonNullable<Importers>;
  let topologyCalls = 0;
  const importTopology = async (): Promise<{ TOPOLOGY: AvatarTopologyData }> => { topologyCalls += 1; return { TOPOLOGY }; };
  return { importers, importTopology, calls, topology: () => topologyCalls };
}

describe('the mesh loader', () => {
  it('fetches nothing until asked, then only the shape asked for, with the triangles', async () => {
    const fake = counted();
    const loader = createAvatarMeshLoader(fake.importers, fake.importTopology);
    expect(loader.get('bola')).toBeUndefined();
    expect(fake.calls).toEqual({});
    const mesh = await loader.load('bola');
    expect(fake.calls).toEqual({ bola: 1 });
    expect(fake.topology()).toBe(1);
    expect(mesh.id).toBe('bola');
    expect(mesh.vertexCount).toBe(2562);
    expect(mesh.vertices.byteLength).toBe(2562 * 8);
    expect(mesh.indices.length).toBe(5120 * 3);
    expect(loader.get('bola')).toBe(mesh);
  });

  it('shares one fetch and one decode among every face that asks, and the triangles among shapes', async () => {
    const fake = counted();
    const loader = createAvatarMeshLoader(fake.importers, fake.importTopology);
    const [a, b, c] = await Promise.all([loader.load('bola'), loader.load('bola'), loader.load('bola')]);
    expect(a).toBe(b);
    expect(b).toBe(c);
    const nube = await loader.load('nube');
    expect(fake.calls).toEqual({ bola: 1, nube: 1 });
    expect(fake.topology()).toBe(1);
    expect(nube.indices).toBe(a.indices);
  });

  it('remembers a failed fetch for a while, doubling the wait, then tries again', async () => {
    const fake = counted({ nube: 2 });
    let clock = 0;
    const loader = createAvatarMeshLoader(fake.importers, fake.importTopology, () => clock);
    const first = loader.load('nube');
    await expect(first).rejects.toThrow('network: nube');
    expect(loader.get('nube')).toBeUndefined();
    // Within the wait: the same failure, no fetch.
    expect(loader.retryIn('nube')).toBe(MESH_RETRY_MS);
    expect(loader.load('nube')).toBe(first);
    clock = MESH_RETRY_MS - 1;
    expect(loader.load('nube')).toBe(first);
    expect(fake.calls.nube).toBe(1);
    // After it: one fetch, which fails again; the wait doubles.
    clock = MESH_RETRY_MS;
    await expect(loader.load('nube')).rejects.toThrow('network: nube');
    expect(fake.calls.nube).toBe(2);
    expect(loader.retryIn('nube')).toBe(2 * MESH_RETRY_MS);
    clock += 2 * MESH_RETRY_MS;
    expect((await loader.load('nube')).id).toBe('nube');
    expect(fake.calls.nube).toBe(3);
    expect(loader.retryIn('nube')).toBe(0);
  });

  it('caps the wait', async () => {
    const fake = counted({ nube: 50 });
    let clock = 0;
    const loader = createAvatarMeshLoader(fake.importers, fake.importTopology, () => clock);
    for (let i = 0; i < 12; i++) {
      await loader.load('nube').catch(() => {});
      clock += loader.retryIn('nube');
    }
    await loader.load('nube').catch(() => {});
    expect(loader.retryIn('nube')).toBe(MESH_RETRY_MAX_MS);
  });

  it('rejects a module that holds another shape or another level', async () => {
    const wrong = { ...counted().importers, bola: async () => ({ MESH: NUBE }) };
    await expect(createAvatarMeshLoader(wrong, async () => ({ TOPOLOGY })).load('bola')).rejects.toThrow(RangeError);
    const level3 = { ...TOPOLOGY, level: 3 };
    await expect(createAvatarMeshLoader(counted().importers, async () => ({ TOPOLOGY: level3 })).load('bola')).rejects.toThrow(RangeError);
  });

  it('with no importers given, loads any shape by its own import (the page loader of mind-faces/avatar)', async () => {
    const mesh = await createAvatarMeshLoader().load('cubo');
    expect(mesh.id).toBe('cubo');
    expect(mesh.indices.length).toBe(5120 * 3);
  });

  it('imports each shape by its own literal path, so a bundler splits one chunk per mesh', () => {
    const source = readFileSync(fileURLToPath(new URL('../src/avatar/meshes.ts', import.meta.url)), 'utf8');
    for (const id of AVATAR_SHAPES) {
      expect(source).toContain(`${id}: () => import('./meshes/${id}.js')`);
      expect(typeof AVATAR_MESH_IMPORTERS[id]).toBe('function');
    }
  });
});

describe('the loader of mind-faces/avatar/lean', () => {
  it('loads the shapes it was given, and refuses another without fetching anything', async () => {
    let topologyCalls = 0;
    const loader = createPickedMeshLoader(
      { bola: async () => ({ MESH: BOLA }) },
      async () => { topologyCalls += 1; return { TOPOLOGY }; },
    );
    await expect(loader.load('nube')).rejects.toThrow('no mesh importer for nube');
    expect(topologyCalls).toBe(0);
    expect((await loader.load('bola')).id).toBe('bola');
    expect(topologyCalls).toBe(1);
  });

  it('loads the shared triangles itself when only the shapes are given', async () => {
    const mesh = await createPickedMeshLoader({ bola: async () => ({ MESH: BOLA }) }).load('bola');
    expect(mesh.indices.length).toBe(5120 * 3);
  });
});
