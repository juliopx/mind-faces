# Changelog

## [0.4.0](https://github.com/juliopx/mind-faces/compare/v0.3.0...v0.4.0) (2026-12-24)


### Features

* **avatar:** round the cube and the accessories where they are drawn large ([#54](https://github.com/juliopx/mind-faces/issues/54)) ([dafd9b7](https://github.com/juliopx/mind-faces/commit/dafd9b7ca99f8fa4ac350790a9207ce57e70c89f))

## [0.3.0](https://github.com/juliopx/mind-faces/compare/v0.2.1...v0.3.0) (2026-12-21)


### ⚠ BREAKING CHANGES

* **avatar:** HEAD_ACCESSORY_VIEW and accessoryView are gone; use avatarView(shape, worn) from mind-faces/core. MF_ACCESSORY_VIEW_ZOOM and MF_ACCESSORY_VIEW_DROP are replaced by MF_AVATAR_FRAMING.

### Bug fixes

* **avatar:** fit the scarf to each body, with a knot that gathers it ([#53](https://github.com/juliopx/mind-faces/issues/53)) ([1bf58f9](https://github.com/juliopx/mind-faces/commit/1bf58f99e6a93158253593624a78f3b830372657))
* **avatar:** frame every shape at the cube's size and make room for a hat ([#51](https://github.com/juliopx/mind-faces/issues/51)) ([52b2378](https://github.com/juliopx/mind-faces/commit/52b23784faa1b9acb9ace8fe6ea590630b4f949a))

## [0.2.1](https://github.com/juliopx/mind-faces/compare/v0.2.0...v0.2.1) (2026-12-19)


### Bug fixes

* **c:** report the whole square on the desktop library's first frame ([#49](https://github.com/juliopx/mind-faces/issues/49)) ([f9e4f73](https://github.com/juliopx/mind-faces/commit/f9e4f7330aac9f756c614b6e4f7d220ef86bff68))

## [0.2.0](https://github.com/juliopx/mind-faces/compare/v0.1.1...v0.2.0) (2026-12-16)


### Features

* **avatar:** draw the body accessories on the web and in C ([#23](https://github.com/juliopx/mind-faces/issues/23)) ([9586262](https://github.com/juliopx/mind-faces/commit/9586262f6e43ae95360b0663c35cdbec635f35cf))
* **avatar:** draw the face accessories on the web and in C ([#21](https://github.com/juliopx/mind-faces/issues/21)) ([dbacc3a](https://github.com/juliopx/mind-faces/commit/dbacc3adb2780638d2be5635ea241c8583516880))
* **avatar:** sway and bend the body accessories ([#25](https://github.com/juliopx/mind-faces/issues/25)) ([d8c66fd](https://github.com/juliopx/mind-faces/commit/d8c66fd7c55ffacf32449dc943121282fba39570))
* **bake:** bake the body accessories and their anchors ([#22](https://github.com/juliopx/mind-faces/issues/22)) ([50bfb65](https://github.com/juliopx/mind-faces/commit/50bfb65d6792b1a9201849e81aba986ccd37f8ce))
* **c:** draft a fast move only where whole frames are too slow ([#39](https://github.com/juliopx/mind-faces/issues/39)) ([1b91bc3](https://github.com/juliopx/mind-faces/commit/1b91bc39dfbf52ff812a4717d6953a8525a2a919))
* **c:** draw a fast move as drafts at half size ([#36](https://github.com/juliopx/mind-faces/issues/36)) ([6141ad7](https://github.com/juliopx/mind-faces/commit/6141ad7263ae7e8815e6b58a0dc78e7389fb273a))
* **c:** hold the pose between redraws of the body ([#35](https://github.com/juliopx/mind-faces/issues/35)) ([8ef1001](https://github.com/juliopx/mind-faces/commit/8ef100175d0773b9eabe9021ec554ec41b09b603))
* **c:** keep the tables the rows read the most in a fast memory ([#37](https://github.com/juliopx/mind-faces/issues/37)) ([cb9521a](https://github.com/juliopx/mind-faces/commit/cb9521abd68e7152d95dc9ef47f11fe9467227f7))
* **core:** the accessory catalogue ([#20](https://github.com/juliopx/mind-faces/issues/20)) ([299cfc0](https://github.com/juliopx/mind-faces/commit/299cfc0033954f34b23a61b43dd25be064b36131))
* **c:** prepare the face on a second core ([#31](https://github.com/juliopx/mind-faces/issues/31)) ([ec4c898](https://github.com/juliopx/mind-faces/commit/ec4c898c839c57de6afcabf6bae687afadf0a8d1))


### Bug fixes

* **avatar:** keep the glasses whole when a face tilts them ([#41](https://github.com/juliopx/mind-faces/issues/41)) ([6f441fa](https://github.com/juliopx/mind-faces/commit/6f441fa680db9ce1cafb7e44d65c4682aa9b62ad))
* **avatar:** let WebGPU build the accessory pipelines, and warn when it refuses ([#26](https://github.com/juliopx/mind-faces/issues/26)) ([7b9940b](https://github.com/juliopx/mind-faces/commit/7b9940b448ad1934828d18c8220cacb31bceeef3))
* **c:** copy whole pixels when a 32-bit buffer catches up ([#34](https://github.com/juliopx/mind-faces/issues/34)) ([f6d8186](https://github.com/juliopx/mind-faces/commit/f6d81860e44363435d27d43b4c6d6ba6f8f524c2))
* **c:** drafts keep timing, so a busy moment does not leave a sharp move in drafts ([#40](https://github.com/juliopx/mind-faces/issues/40)) ([199ea8b](https://github.com/juliopx/mind-faces/commit/199ea8b6fff538e3567e75ba7990f751344cd796))
* **core:** walk the reply's words instead of matching them with a regex ([#18](https://github.com/juliopx/mind-faces/issues/18)) ([44b2c91](https://github.com/juliopx/mind-faces/commit/44b2c91b6116dc55be76c3427d138e7b2c06e530))
* the slow regexes and the unchecked snprintf CodeQL found ([#16](https://github.com/juliopx/mind-faces/issues/16)) ([75b3dad](https://github.com/juliopx/mind-faces/commit/75b3dad222ab2c8410a1ce1feb31eb1c8ff13603))


### Performance

* **c:** draw a dressed frame with less work, the same pixels ([#27](https://github.com/juliopx/mind-faces/issues/27)) ([b3541d3](https://github.com/juliopx/mind-faces/commit/b3541d345016670ac6b03129e2300fe79f4ab8fb))
* **c:** draw and send only what changed on the face ([#32](https://github.com/juliopx/mind-faces/issues/32)) ([deeafa6](https://github.com/juliopx/mind-faces/commit/deeafa67a2812cbcf850a41c2ad553a58b92405d))
* **c:** keep less per vertex and triangle of a mesh frame, ask a silhouette edge's points at once ([0a9867f](https://github.com/juliopx/mind-faces/commit/0a9867f14d950ceda840c03f1ded7287d4e7bde1))
* **c:** keep the frames' bookkeeping and the mouth's scratch out of internal RAM ([#38](https://github.com/juliopx/mind-faces/issues/38)) ([edfa484](https://github.com/juliopx/mind-faces/commit/edfa48465ad68a00b4b6800ffac63193fbe6ce63))
* **c:** let the rows find what lies beyond each silhouette edge ([#29](https://github.com/juliopx/mind-faces/issues/29)) ([4e81047](https://github.com/juliopx/mind-faces/commit/4e81047c9176479c5a471f24423a59ff10f0e65b))
* **c:** settle a dressed body's overlaps by stretches and prepare the span masks' edges once ([#30](https://github.com/juliopx/mind-faces/issues/30)) ([7e4e3cb](https://github.com/juliopx/mind-faces/commit/7e4e3cbcbdf6d0b54e058a40d1f39860f6c8659b))
* **c:** take the next scene while the frame is shown, and make up for a slow frame ([#33](https://github.com/juliopx/mind-faces/issues/33)) ([867cdfb](https://github.com/juliopx/mind-faces/commit/867cdfb6e82f36069459ba11d876cbda6ed03093))

## [0.1.1](https://github.com/juliopx/mind-faces/compare/v0.1.0...v0.1.1) (2026-12-12)


### Bug fixes

* **avatar:** show the silhouette, not a bare face, after the page was hidden ([#6](https://github.com/juliopx/mind-faces/issues/6)) ([f568583](https://github.com/juliopx/mind-faces/commit/f56858362a73471e3b680d47f35af9eb5bffe7e0))
