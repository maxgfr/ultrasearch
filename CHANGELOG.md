# Changelog

All notable changes to this project are documented here, generated automatically from the [Conventional Commits](https://www.conventionalcommits.org/) by [semantic-release](https://github.com/semantic-release/semantic-release).

## [1.55.11](https://github.com/maxgfr/ultrasearch/compare/v1.55.10...v1.55.11) (2026-12-29)

### Bug Fixes

* **flights:** tell the empty form Google serves to a data center from a page nobody can read ([8279709](https://github.com/maxgfr/ultrasearch/commit/82797094615a1859944772f59e305581b57dfd1f))

## [1.55.10](https://github.com/maxgfr/ultrasearch/compare/v1.55.9...v1.55.10) (2026-12-28)

### Bug Fixes

* **engine:** update shared engines and maintenance tool ([7821ae2](https://github.com/maxgfr/ultrasearch/commit/7821ae25cd1a15a8db108b3139b58f5f7c1e54ed))

## [1.55.9](https://github.com/maxgfr/ultrasearch/compare/v1.55.8...v1.55.9) (2026-12-24)

### Bug Fixes

* **engine:** update shared engines and maintenance tool ([875da35](https://github.com/maxgfr/ultrasearch/commit/875da358a1268ec99090025266528afe46dda0dc))

## [1.55.8](https://github.com/maxgfr/ultrasearch/compare/v1.55.7...v1.55.8) (2026-12-24)

### Bug Fixes

* **engine:** update shared engines and maintenance tool ([86a9982](https://github.com/maxgfr/ultrasearch/commit/86a99821647fc2f11eef16ae1368791ea930d2ba))

## [1.55.7](https://github.com/maxgfr/ultrasearch/compare/v1.55.6...v1.55.7) (2026-12-24)

### Bug Fixes

* **merge:** keep the text of a page that another sub-question could not read ([bff9ddd](https://github.com/maxgfr/ultrasearch/commit/bff9ddd9ba8cff99eeb504c5c158d1a6281b9568))
* **render:** call a report grounded only when every claim was judged as it stands ([4424edc](https://github.com/maxgfr/ultrasearch/commit/4424edcc303bc379e8912284560674f3c8daad34))
* **verify:** count the claims the worklist left out ([79cd7f7](https://github.com/maxgfr/ultrasearch/commit/79cd7f718edc5e9074b228ccf98bea9201ada472))
* **verify:** let no uncited source stand in for one that does not support a claim ([9c28850](https://github.com/maxgfr/ultrasearch/commit/9c2885064311997614496d523f82817294e42b22))

## [1.55.6](https://github.com/maxgfr/ultrasearch/compare/v1.55.5...v1.55.6) (2026-12-23)

### Bug Fixes

* **verify:** do not say every claim is backed when some have no verdict ([97ab0b0](https://github.com/maxgfr/ultrasearch/commit/97ab0b086ea8a05c712fb5dc3900ab2f69305aff))

## [1.55.5](https://github.com/maxgfr/ultrasearch/compare/v1.55.4...v1.55.5) (2026-12-23)

### Bug Fixes

* **engine:** update shared engines and maintenance tool ([1cc84b5](https://github.com/maxgfr/ultrasearch/commit/1cc84b5150748e1538ed8b04fc18fae278c08f47))

## [1.55.4](https://github.com/maxgfr/ultrasearch/compare/v1.55.3...v1.55.4) (2026-12-23)

### Bug Fixes

* **clinical:** count "vitamin d" and "vitamin" as one word of the question ([877b4e2](https://github.com/maxgfr/ultrasearch/commit/877b4e27a67aa7b150704276354b2edc5998abe9))
* **engine:** update webindex to 1.43.0 ([a8df6e8](https://github.com/maxgfr/ultrasearch/commit/a8df6e88edece1c28237a40cf50f41a832e80444))
* give each run a folder of its own, and stay offline in refcheck ([446e827](https://github.com/maxgfr/ultrasearch/commit/446e82702dab608d8e4661f3e55c1e9437d3b98d))

## [1.55.3](https://github.com/maxgfr/ultrasearch/compare/v1.55.2...v1.55.3) (2026-12-22)

### Bug Fixes

* **flights:** let the freshest observation of an offer decide, in any order ([c728c9a](https://github.com/maxgfr/ultrasearch/commit/c728c9a2c3653907f38ac74a561c9a9992ad2a3d))
* refuse unsupported claims, keep earlier evidence, strip credentials from links ([d3cd072](https://github.com/maxgfr/ultrasearch/commit/d3cd072a1006955a3b2b5e7baa13bc9e7c0a5e3d))

## [1.55.2](https://github.com/maxgfr/ultrasearch/compare/v1.55.1...v1.55.2) (2026-12-22)

### Bug Fixes

* keep distinct papers, French clinical runs and yes/no answers right ([465317c](https://github.com/maxgfr/ultrasearch/commit/465317c96034d6c8a12f97c1d195e8b53cdf176f))
* read "599€24 mois" as a count, keep commas in --urls, check claims of no evidence ([fd3bca3](https://github.com/maxgfr/ultrasearch/commit/fd3bca31aef02dbcd8dfb7bdf04e8ea073bacb5f))

## [1.55.1](https://github.com/maxgfr/ultrasearch/compare/v1.55.0...v1.55.1) (2026-12-22)

### Bug Fixes

* **engine:** update shared engines and maintenance tool ([8912ee2](https://github.com/maxgfr/ultrasearch/commit/8912ee2f56d4a63cef44a948d3f9299efcc510cd))

# [1.55.0](https://github.com/maxgfr/ultrasearch/compare/v1.54.0...v1.55.0) (2026-12-22)

### Bug Fixes

* **clinical:** merge duplicate papers by title and drop off-topic index records ([a61a6f3](https://github.com/maxgfr/ultrasearch/commit/a61a6f378921267847e5ca95afd9ab94353b6045))

### Features

* **lookup:** a short path for one-fact questions, checked as the user reads it ([ad0e75f](https://github.com/maxgfr/ultrasearch/commit/ad0e75fb162126154e2cb53316765e17273b4e57))
* **report:** outline the report in the question's language ([b7bd802](https://github.com/maxgfr/ultrasearch/commit/b7bd802c52d7bf9972e4e957aea4e2046f013e13))

# [1.54.0](https://github.com/maxgfr/ultrasearch/compare/v1.53.0...v1.54.0) (2026-12-22)

### Bug Fixes

* **check:** keep the figures of neighbouring table cells apart ([0dbaa5f](https://github.com/maxgfr/ultrasearch/commit/0dbaa5fd0192cdfe7eca951a655550a394340c24))
* **check:** know the year of a source and decimals without a zero ([2c5c1d3](https://github.com/maxgfr/ultrasearch/commit/2c5c1d36843b702c0f572f5b05ce648402f72e42))
* **check:** read the middle-dot decimal of medical journals ([8c4e026](https://github.com/maxgfr/ultrasearch/commit/8c4e026f56f8d783398f34c2ede29200a8aa1219))
* **clinical:** find records for a question asked in plain words ([47a1db6](https://github.com/maxgfr/ultrasearch/commit/47a1db6cb1db3dbbba01b967e4e83828af02057e))
* **cli:** say what to do when a route or a run directory is refused ([d93319b](https://github.com/maxgfr/ultrasearch/commit/d93319bb51665cb96d84641e3f599d6da6bba74c))
* **gather:** keep pages whose title names the subject on topic ([3b93d71](https://github.com/maxgfr/ultrasearch/commit/3b93d716e642877aa739845be3e8977f0bc27fbe))

### Features

* **fetch:** add the passages of a held page on another aspect ([648fcfe](https://github.com/maxgfr/ultrasearch/commit/648fcfef45a48a7991f0cb92ef532e6d7d52882b))
* **ingest:** take back a page the host read past a human check ([c5235bd](https://github.com/maxgfr/ultrasearch/commit/c5235bd20742eb76b46857cae219bed77cb4f981))

# [1.53.0](https://github.com/maxgfr/ultrasearch/compare/v1.52.4...v1.53.0) (2026-12-22)

### Features

* **cli:** print one command's flags with '<command> --help' ([0e95f7e](https://github.com/maxgfr/ultrasearch/commit/0e95f7e7a8bd1f6ebbdf4c3da34888e130b0986a))
* **skill:** keep in SKILL.md what most runs need, 56 KB down to 8 ([e1da9a8](https://github.com/maxgfr/ultrasearch/commit/e1da9a86c089ee4e58ac5feefff3ef91adb68aff))

## [1.52.4](https://github.com/maxgfr/ultrasearch/compare/v1.52.3...v1.52.4) (2026-12-22)

### Bug Fixes

* **check:** refuse a quotation its source does not carry ([693b1dc](https://github.com/maxgfr/ultrasearch/commit/693b1dccc964e1e05ea4039e8241427ddfad4411))
* **dossier:** keep page text from becoming structure or orders ([07abea8](https://github.com/maxgfr/ultrasearch/commit/07abea820f63a9cc99a1fa6f19b0136842614722))
* **flights:** never rank a stale price or call a blocked page empty ([aa6ec4c](https://github.com/maxgfr/ultrasearch/commit/aa6ec4ca4c3d493a034bc449c4a18f4ff5f6d886))
* **search:** report a blocked engine as unknown, not as empty ([4011cc1](https://github.com/maxgfr/ultrasearch/commit/4011cc15248ed09650c819dbd63de72cfdbea64a))

## [1.52.3](https://github.com/maxgfr/ultrasearch/compare/v1.52.2...v1.52.3) (2026-12-21)

### Bug Fixes

* **engine:** update shared engines and maintenance tool ([8a96e99](https://github.com/maxgfr/ultrasearch/commit/8a96e99235f6197f20b549e7e960435c37e24057))

## [1.52.2](https://github.com/maxgfr/ultrasearch/compare/v1.52.1...v1.52.2) (2026-12-19)

### Bug Fixes

* parse isolated Vancouver references and keep reports in the gather directory ([5a74bbb](https://github.com/maxgfr/ultrasearch/commit/5a74bbbb63578caa5e7a27b03157ed626671c5b2))

## [1.52.1](https://github.com/maxgfr/ultrasearch/compare/v1.52.0...v1.52.1) (2026-12-15)

### Bug Fixes

* **engine:** update shared engines and maintenance tool ([3b13585](https://github.com/maxgfr/ultrasearch/commit/3b135854c38bc97e59f19ae38ac3211594876796))

# [1.52.0](https://github.com/maxgfr/ultrasearch/compare/v1.51.2...v1.52.0) (2026-12-08)

### Features

* **flights:** compare live fares and flexible travel dates ([9070a5a](https://github.com/maxgfr/ultrasearch/commit/9070a5ae35a366f8c3898a8664bc8fc257704b80))

## [1.51.2](https://github.com/maxgfr/ultrasearch/compare/v1.51.1...v1.51.2) (2026-12-07)

### Bug Fixes

* **engine:** update shared engines and maintenance tool ([3cf213b](https://github.com/maxgfr/ultrasearch/commit/3cf213b8c2956325e8f2f5e52be51cecd029ecf3))

## [1.51.1](https://github.com/maxgfr/ultrasearch/compare/v1.51.0...v1.51.1) (2026-12-04)

### Bug Fixes

* **engine:** update the webindex engine to 1.42.2 and show Firecrawl Local versions in doctor ([61bb4d6](https://github.com/maxgfr/ultrasearch/commit/61bb4d6f6b7e1ffd92e8b957b7e3210668c692ef))

# [1.51.0](https://github.com/maxgfr/ultrasearch/compare/v1.50.0...v1.51.0) (2026-12-03)

### Features

* **engine:** pin webindex 1.41.1 — Firecrawl Local only rescues pages the built-in reader missed ([65a562b](https://github.com/maxgfr/ultrasearch/commit/65a562b0b6639c8c04428cb4bf14e6114083b764))

# [1.50.0](https://github.com/maxgfr/ultrasearch/compare/v1.49.0...v1.50.0) (2026-12-03)

### Features

* **engine:** pin webindex 1.41.0 — Firecrawl Local starts on first use ([6762f52](https://github.com/maxgfr/ultrasearch/commit/6762f52497f4e095640ec908e475531c689ad816))

# [1.49.0](https://github.com/maxgfr/ultrasearch/compare/v1.48.4...v1.49.0) (2026-12-03)

### Features

* **engine:** pin webindex 1.40.1 and support Firecrawl Local ([ca87c14](https://github.com/maxgfr/ultrasearch/commit/ca87c149995065867898783d4cc5e0b4612fab40))

## [1.48.4](https://github.com/maxgfr/ultrasearch/compare/v1.48.3...v1.48.4) (2026-12-02)

### Bug Fixes

* **engine:** update shared engines and maintenance tool ([71a8096](https://github.com/maxgfr/ultrasearch/commit/71a80965bba0c9ed64eb70c676434f39048a22f8))

## [1.48.3](https://github.com/maxgfr/ultrasearch/compare/v1.48.2...v1.48.3) (2026-12-02)

### Bug Fixes

* **engine:** update shared engines and maintenance tool ([cd46dc1](https://github.com/maxgfr/ultrasearch/commit/cd46dc1e1931f32b9bed1ec6dd43adac6a0b7d24))

## [1.48.2](https://github.com/maxgfr/ultrasearch/compare/v1.48.1...v1.48.2) (2026-11-30)


### Bug Fixes

* **engine:** repin webindex v1.38.0 and use its harness module ([#84](https://github.com/maxgfr/ultrasearch/issues/84)) ([1b12adb](https://github.com/maxgfr/ultrasearch/commit/1b12adb229317c2b9136434609b56b191710b8b6)), closes [maxgfr/webindex#62](https://github.com/maxgfr/webindex/issues/62) [#83](https://github.com/maxgfr/ultrasearch/issues/83)

## [1.48.1](https://github.com/maxgfr/ultrasearch/compare/v1.48.0...v1.48.1) (2026-11-30)


### Bug Fixes

* **harness:** hand only walled pages to other harnesses; settable budget ([#82](https://github.com/maxgfr/ultrasearch/issues/82)) ([a6daa35](https://github.com/maxgfr/ultrasearch/commit/a6daa352c016d021d4f7360c7951aa6432549fc6)), closes [#81](https://github.com/maxgfr/ultrasearch/issues/81)

# [1.48.0](https://github.com/maxgfr/ultrasearch/compare/v1.47.2...v1.48.0) (2026-11-30)


### Features

* **harness:** opt-in multi-harness search and wall rescue; read dated code tests ([#80](https://github.com/maxgfr/ultrasearch/issues/80)) ([c14a4cf](https://github.com/maxgfr/ultrasearch/commit/c14a4cff894160b854d96630fa58177ba6ac543e)), closes [#79](https://github.com/maxgfr/ultrasearch/issues/79)

## [1.47.2](https://github.com/maxgfr/ultrasearch/compare/v1.47.1...v1.47.2) (2026-11-30)


### Bug Fixes

* **deals:** read real codes, keep merchant pages, honour seed domains, match decimals ([#78](https://github.com/maxgfr/ultrasearch/issues/78)) ([4e86d67](https://github.com/maxgfr/ultrasearch/commit/4e86d67e2e670bc23f97673574e61e804f7c2f2f)), closes [#77](https://github.com/maxgfr/ultrasearch/issues/77)

## [1.47.1](https://github.com/maxgfr/ultrasearch/compare/v1.47.0...v1.47.1) (2026-11-27)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([a9108a8](https://github.com/maxgfr/ultrasearch/commit/a9108a846478bf37e8dd4b2a231907b368adcab7))

# [1.47.0](https://github.com/maxgfr/ultrasearch/compare/v1.46.2...v1.47.0) (2026-11-23)


### Features

* **backends:** add zenodo, and search the web before asking a human ([ae628e4](https://github.com/maxgfr/ultrasearch/commit/ae628e4ff735ca464c704705fe9a25cb87e3f3d0))

## [1.46.2](https://github.com/maxgfr/ultrasearch/compare/v1.46.1...v1.46.2) (2026-11-11)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([cdae805](https://github.com/maxgfr/ultrasearch/commit/cdae805f6941fe4747c6b362fc73e4904da83423))

## [1.46.1](https://github.com/maxgfr/ultrasearch/compare/v1.46.0...v1.46.1) (2026-11-11)


### Bug Fixes

* **refcheck:** settle a doubtful reference number by what follows it, and name every line folded ([775a7fa](https://github.com/maxgfr/ultrasearch/commit/775a7fa1996e63028843622626f8ffc08c82fbdb))

# [1.46.0](https://github.com/maxgfr/ultrasearch/compare/v1.45.5...v1.46.0) (2026-11-11)


### Bug Fixes

* **backoff:** try a 502, a 504 or a dropped connection once more ([54f738d](https://github.com/maxgfr/ultrasearch/commit/54f738d9e3f70c9c72ebabc3ba2f8486edb64b7a))
* **browser:** keep the browser rung off under CI ([f752268](https://github.com/maxgfr/ultrasearch/commit/f7522680b69cee047f4043ab119a8971321b3579))
* **codes:** stop reading 'des 10€ de remise' as a minimum spend ([e75eaf7](https://github.com/maxgfr/ultrasearch/commit/e75eaf7dc1e6407c2bd68012ba940c88aa6a20e1))
* **dossier:** narrow the report guard to the tiers, and spare extracts on an empty run ([bfa4d4f](https://github.com/maxgfr/ultrasearch/commit/bfa4d4f4cbf4182015ae062ea3a69167ca5ece78))
* **dossier:** refuse to renumber a report's sources, and let one process write a dossier at a time ([3b18b54](https://github.com/maxgfr/ultrasearch/commit/3b18b54fa117296bca1c068462fabdf32f3ce189))
* **fetch:** look up the arXiv record of a single fetched paper ([bde8a51](https://github.com/maxgfr/ultrasearch/commit/bde8a515c8d369471f410be5afd5756fe9f3fa16))
* **gather:** say when --search max raised an explicit --per-source ([74e389c](https://github.com/maxgfr/ultrasearch/commit/74e389c8fff0dce76796965d889e6b8bde8b6ed8))
* **identity:** spell a DOI one way in every command ([3a8623c](https://github.com/maxgfr/ultrasearch/commit/3a8623c3cb1e9b4ebd73fdec00975d5941f46f5e))
* **lock:** let readers past a waiting writer, read flags per command, clear a dead lock once ([2cde3b8](https://github.com/maxgfr/ultrasearch/commit/2cde3b884cb3aedd3db25e47d55e48bbc6d6b82c))
* **lock:** never spin on a dead lock, and see through a reused pid ([3105ac7](https://github.com/maxgfr/ultrasearch/commit/3105ac79a3222bc76339e755dbf3f8bfa1851027))
* **lock:** one lock per dossier however its path is spelled ([3550e84](https://github.com/maxgfr/ultrasearch/commit/3550e840cb490654c3d3deba830420357b5b7890))
* **mcp:** close three ways past --root ([9b74ee7](https://github.com/maxgfr/ultrasearch/commit/9b74ee7201406169d2f368234dae8416d9de4868))
* **mcp:** refuse a .. segment under --root, and check --run against it at start ([6d8208d](https://github.com/maxgfr/ultrasearch/commit/6d8208d4ce96fd4fff4fdc74a7d743a3d7f49d5d))
* **ncbi:** read a PubMed abstract with one paced retry loop ([fc596fa](https://github.com/maxgfr/ultrasearch/commit/fc596fad5ec18bc3acc364d3a9f38bec14a5239d))
* **pepper:** keep a price of 0 and count expired threads among those returned ([6b8899c](https://github.com/maxgfr/ultrasearch/commit/6b8899c8ed54f9c3993b5afb8d8c21e6ae1b4faf))
* **refcheck:** a bare '1 …' restarts the list only when authors follow ([4e49a45](https://github.com/maxgfr/ultrasearch/commit/4e49a45b59cf74e57df72a2c1d29f9500ace1116))
* **refcheck:** a wrapped year with a dot stays put, and a repeated number is named ([f3a0aef](https://github.com/maxgfr/ultrasearch/commit/f3a0aef802834e8cfd9f69d3b20bbc42de1750ca))
* **refcheck:** keep every numbered reference; refuse only a wrapped date ([26f9931](https://github.com/maxgfr/ultrasearch/commit/26f993151abfbdfcd1a5d3a192a213753ad64c05))
* **refcheck:** read a wrapped reference line and an unknown call for what they are ([39641bd](https://github.com/maxgfr/ultrasearch/commit/39641bd430958bcf327fd33861f2449c6ac7815f))
* **release:** fail when sync-version cannot find a version to set ([04323c5](https://github.com/maxgfr/ultrasearch/commit/04323c500661b9a983f1f291bbd4fd17aeeedb11))
* **since:** leave the far end of the PubMed and Europe PMC windows open ([ab8800b](https://github.com/maxgfr/ultrasearch/commit/ab8800bc20651b8552c10d49d0f6cea8a0cee2fc))
* **walls:** re-read a cached wall without turning the cache off for every other read ([e17bb5c](https://github.com/maxgfr/ultrasearch/commit/e17bb5cded5bfe6413c746b913f954eb0ca7e750))


### Features

* **mcp:** confine every path a client names with --root ([31e8e15](https://github.com/maxgfr/ultrasearch/commit/31e8e153dd2980a188c9908f234f4ae62caf0fb6))
* **since:** filter the scholarly backends by date too ([e3c58fc](https://github.com/maxgfr/ultrasearch/commit/e3c58fc5fa6d182817e33a81b26bf7e3071d5078))

## [1.45.5](https://github.com/maxgfr/ultrasearch/compare/v1.45.4...v1.45.5) (2026-11-11)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([ba773c8](https://github.com/maxgfr/ultrasearch/commit/ba773c8a97af2223ccf8b08a651b09633a2dfa96))

## [1.45.4](https://github.com/maxgfr/ultrasearch/compare/v1.45.3...v1.45.4) (2026-11-10)


### Bug Fixes

* **dblp:** name an anti-bot challenge instead of calling it an empty answer ([0e1af1f](https://github.com/maxgfr/ultrasearch/commit/0e1af1fbbb2bb69ac678bdb2f76b5c6065a47aba))

## [1.45.3](https://github.com/maxgfr/ultrasearch/compare/v1.45.2...v1.45.3) (2026-11-10)


### Bug Fixes

* **dblp:** tell an empty answer, a throttle and a failure apart ([86b7834](https://github.com/maxgfr/ultrasearch/commit/86b7834d43ad03f2dff8aa4296da9d2898655805))


### Performance Improvements

* **codes:** find sentence ends and repeat counts once per page ([fff38ee](https://github.com/maxgfr/ultrasearch/commit/fff38eeb970213cb8d7cff8c921dbbce91c779eb))
* **passages:** bound the boundary search to the window it serves ([758d433](https://github.com/maxgfr/ultrasearch/commit/758d433fc032aef31b5ece4d37eff772aecbefad))
* **relink:** scan each extract once across auto-relink rounds ([30f95b5](https://github.com/maxgfr/ultrasearch/commit/30f95b5dd73bbe2504f7c2cb639fbdf45b5a9462))
* **wikipedia:** read each page summary once per run ([8320a27](https://github.com/maxgfr/ultrasearch/commit/8320a27f14767667413765b3153b3ef09e4a2db2))

## [1.45.2](https://github.com/maxgfr/ultrasearch/compare/v1.45.1...v1.45.2) (2026-11-10)


### Bug Fixes

* **bibtex:** keep a url with braces inside its field ([2abe0e6](https://github.com/maxgfr/ultrasearch/commit/2abe0e6ab0a20c498e1a8ac2a91169fdf503517a))
* **check:** mask a CRLF report the way an LF one is masked ([f2771d2](https://github.com/maxgfr/ultrasearch/commit/f2771d206b2258ea713c3f0eea6e198958f8d83e))
* **check:** match a claim's numeral as a number, not as a substring ([5f04b99](https://github.com/maxgfr/ultrasearch/commit/5f04b99d51c69b045491b618049e769610db7707))
* **check:** score a cited sentence filed under an index-like table header ([c06b9d1](https://github.com/maxgfr/ultrasearch/commit/c06b9d15ec00cf0dadc4fb51d667523431ba58c7))
* **cli:** reject a numeric flag that floors to zero ([6bd0b0e](https://github.com/maxgfr/ultrasearch/commit/6bd0b0e52178d1599d2bf3ccf5d8fa547fb0343b))
* **dossier:** refuse a source whose extract path leaves the dossier ([7275cf9](https://github.com/maxgfr/ultrasearch/commit/7275cf906e6867ce013616150a033e9d735e1d79))
* **drop:** rewrite DOSSIER.md with the dossier's own report template ([ad17460](https://github.com/maxgfr/ultrasearch/commit/ad1746074c9a0a848d527d34634cfe40beedeb7f))
* **europepmc:** keep the text after a literal less-than in an abstract ([df6468f](https://github.com/maxgfr/ultrasearch/commit/df6468f5349208342d7d2fb0b20cade4cf5d9123))
* **fetch:** do not credit an endpoint that returned nothing ([f195ca2](https://github.com/maxgfr/ultrasearch/commit/f195ca2566840d27fc91d7272575bed2ca4dc0aa))
* **gather:** compare --exclude-domains and --seed-domains as hosts ([90d4734](https://github.com/maxgfr/ultrasearch/commit/90d4734b7db6caa7936875c6cf5b682c9e9cac03))
* **gather:** do not hand a merged record the loser's text provenance ([a9c5a26](https://github.com/maxgfr/ultrasearch/commit/a9c5a266e4f333d790b0592c99d37ae06b62af55))
* **gather:** keep a Wayback rescue of a redirected page across rounds ([e1f0c84](https://github.com/maxgfr/ultrasearch/commit/e1f0c84301b57a5f116471ed7c2d63a82cd93b82))
* **gather:** report each backend once in the manifest ([a1d8931](https://github.com/maxgfr/ultrasearch/commit/a1d8931e3de6533357fec88c87865053c7756c9b))
* **mcp:** refuse half of a shards/shard pair in ultrasearch_verify ([f4d92e1](https://github.com/maxgfr/ultrasearch/commit/f4d92e1be0904314ec2a1fc716e519cec98d1b47))
* **ncbi:** keep the text after a list nested in a JATS paragraph ([42e5523](https://github.com/maxgfr/ultrasearch/commit/42e55238d386e2473b491a9c40f30abab5796305))
* **queries:** shell-quote the question and the engine path in printed commands ([14aa1c7](https://github.com/maxgfr/ultrasearch/commit/14aa1c7b4c1438e14aaeeab08b9f03c737c9dbe1))
* **refcheck:** do not sum two spelled-out numbers joined by 'and' ([69222eb](https://github.com/maxgfr/ultrasearch/commit/69222eb78bf6eb78d781bad4e5ae9f45a828fc66))
* **refcheck:** write authors family-first so refs.bib names them right ([3937d4a](https://github.com/maxgfr/ultrasearch/commit/3937d4a9bbeae08d45eaad8beea5cdac981ed428))
* **relink:** take a source id in either case ([3b629ca](https://github.com/maxgfr/ultrasearch/commit/3b629ca5bd3b99beeb903702336a343713d395fc))
* **render:** close a code fence where check closes it ([f68258d](https://github.com/maxgfr/ultrasearch/commit/f68258d3e12a406b9de2dbc194afa0690921ad4b))
* **render:** escape every dossier value written into index.html ([e3a5622](https://github.com/maxgfr/ultrasearch/commit/e3a5622389c03301b0dda1fa1c57e2ee1e240971))
* **render:** keep a trailing hash that is part of a heading ([41b1024](https://github.com/maxgfr/ultrasearch/commit/41b10240ef8052e0e06d314a9b3a304a3d5058b6))
* **render:** never stall on an empty heading or a CRLF report ([45d63de](https://github.com/maxgfr/ultrasearch/commit/45d63de64edb6644ec46db668459a9189f85f845))
* **searxng:** map --since onto a time range that covers it ([e77f180](https://github.com/maxgfr/ultrasearch/commit/e77f1802fca01d3682aad17b5aee428d6b2674fe))
* **stackexchange:** say a refusal is a refusal, not 'no results' ([d1b5bca](https://github.com/maxgfr/ultrasearch/commit/d1b5bcaf707b1144da3cf6cce2625eee7eaf6c02))
* **standards:** search RFC titles for a phrase a title can contain ([d706e24](https://github.com/maxgfr/ultrasearch/commit/d706e240512e8b6246069553725a51f05c2a5b41))
* **templates:** never resolve a mode or template through Object.prototype ([7bd0c77](https://github.com/maxgfr/ultrasearch/commit/7bd0c77db0296430abd8511f4ea441c6aa266e4e))
* **wikipedia:** only a language code can become the wiki host ([06301e3](https://github.com/maxgfr/ultrasearch/commit/06301e307c0effcca956cb39ce31f560b6a6cef8))

## [1.45.1](https://github.com/maxgfr/ultrasearch/compare/v1.45.0...v1.45.1) (2026-10-30)


### Bug Fixes

* **doctor:** describe the quiet browser window and the ask before a handoff ([#65](https://github.com/maxgfr/ultrasearch/issues/65)) ([92b38af](https://github.com/maxgfr/ultrasearch/commit/92b38af8dd73bbaadcd9ddec4217437048448600)), closes [#64](https://github.com/maxgfr/ultrasearch/issues/64)

# [1.45.0](https://github.com/maxgfr/ultrasearch/compare/v1.44.0...v1.45.0) (2026-10-30)


### Features

* **human:** ask the person once before handing challenged pages over during a run ([#63](https://github.com/maxgfr/ultrasearch/issues/63)) ([49b5ab1](https://github.com/maxgfr/ultrasearch/commit/49b5ab1d8a100775900f2ead6d8ceff11d17f26c)), closes [#62](https://github.com/maxgfr/ultrasearch/issues/62)

# [1.44.0](https://github.com/maxgfr/ultrasearch/compare/v1.43.2...v1.44.0) (2026-10-30)


### Features

* **human:** hand a challenged page to the person before gather, ingest and fetch end ([#61](https://github.com/maxgfr/ultrasearch/issues/61)) ([73dd968](https://github.com/maxgfr/ultrasearch/commit/73dd9680d1310beb1dae0190ee48bd59361d9a4c)), closes [#60](https://github.com/maxgfr/ultrasearch/issues/60)

## [1.43.2](https://github.com/maxgfr/ultrasearch/compare/v1.43.1...v1.43.2) (2026-10-29)


### Bug Fixes

* **gather:** never bank an anti-bot challenge as a source, on webindex 1.36.1 ([08b8fb5](https://github.com/maxgfr/ultrasearch/commit/08b8fb57df5f0a9eb91bef1072bd779011c0bd9e))

## [1.43.1](https://github.com/maxgfr/ultrasearch/compare/v1.43.0...v1.43.1) (2026-10-29)


### Bug Fixes

* **plan:** create the sub-question folders under --run-root ([2520a09](https://github.com/maxgfr/ultrasearch/commit/2520a099c98b3e9695f58ef44b8be80657ecd374))
* **verify:** say when the pair cap cut the worklist, and gate on every pair ([d9a7740](https://github.com/maxgfr/ultrasearch/commit/d9a7740e78b10041c3d2fd5a71328e58a59277f7))

# [1.43.0](https://github.com/maxgfr/ultrasearch/compare/v1.42.7...v1.43.0) (2026-10-26)


### Features

* **human:** hand walled pages to the person, plus five fixes from a real research run ([#57](https://github.com/maxgfr/ultrasearch/issues/57)) ([64e861f](https://github.com/maxgfr/ultrasearch/commit/64e861f5f8c7de6f84a54c79e40ccc37b0306064))

## [1.42.7](https://github.com/maxgfr/ultrasearch/compare/v1.42.6...v1.42.7) (2026-10-26)


### Bug Fixes

* **arxiv:** widen the query step by step, skip digit terms, cite abstracts over https ([cefd9ed](https://github.com/maxgfr/ultrasearch/commit/cefd9ed570932ae4dee264f50961d5d2e3941fdd))

## [1.42.6](https://github.com/maxgfr/ultrasearch/compare/v1.42.5...v1.42.6) (2026-10-26)


### Bug Fixes

* **gather:** weight the off-topic term share by IDF ([d62ad7d](https://github.com/maxgfr/ultrasearch/commit/d62ad7da203ab8bb3b84980984e8694716e988c5))

## [1.42.5](https://github.com/maxgfr/ultrasearch/compare/v1.42.4...v1.42.5) (2026-10-25)


### Bug Fixes

* **arxiv:** require the distinctive query words instead of any of them ([cb0283b](https://github.com/maxgfr/ultrasearch/commit/cb0283b5518c8f90355fe3a8507283bf2de88a04))

## [1.42.4](https://github.com/maxgfr/ultrasearch/compare/v1.42.3...v1.42.4) (2026-10-24)


### Bug Fixes

* **gather:** widen the coverage window to one source per question term ([47f8ebf](https://github.com/maxgfr/ultrasearch/commit/47f8ebf949f2fda8304d7504507ac78518032740))

## [1.42.3](https://github.com/maxgfr/ultrasearch/compare/v1.42.2...v1.42.3) (2026-10-24)


### Bug Fixes

* **arxiv:** read the record of arXiv pages found by web search ([3b6da28](https://github.com/maxgfr/ultrasearch/commit/3b6da280cab68d31c5251093ac8582efca996019))

## [1.42.2](https://github.com/maxgfr/ultrasearch/compare/v1.42.1...v1.42.2) (2026-10-20)


### Bug Fixes

* finish the host rename in the dossier label, search flag note and invocation docs ([#50](https://github.com/maxgfr/ultrasearch/issues/50)) ([999f5fb](https://github.com/maxgfr/ultrasearch/commit/999f5fb6f8ddf6d7cbf68b3f74529c2bc7285982))

## [1.42.1](https://github.com/maxgfr/ultrasearch/compare/v1.42.0...v1.42.1) (2026-10-20)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([c9eea4a](https://github.com/maxgfr/ultrasearch/commit/c9eea4a5e475c987df71b4375aebc8bbcf2f4e14))

# [1.42.0](https://github.com/maxgfr/ultrasearch/compare/v1.41.1...v1.42.0) (2026-10-20)


### Features

* rename the claude web engine to host and make hints agent-neutral ([#48](https://github.com/maxgfr/ultrasearch/issues/48)) ([d7095fd](https://github.com/maxgfr/ultrasearch/commit/d7095fd1a81f1fd46c5f8d83e039c5ba76ac8615))

## [1.41.1](https://github.com/maxgfr/ultrasearch/compare/v1.41.0...v1.41.1) (2026-10-10)


### Bug Fixes

* harden PubMed reads, walls, dedupe and refcheck after the thesis audit ([5ffbaf5](https://github.com/maxgfr/ultrasearch/commit/5ffbaf54928a7d3e7907d622fcbcfcb07ba0ff14))

# [1.41.0](https://github.com/maxgfr/ultrasearch/compare/v1.40.0...v1.41.0) (2026-10-10)


### Features

* **refcheck:** bibliography verification and the verification template ([a5f062c](https://github.com/maxgfr/ultrasearch/commit/a5f062c31b05d8db7e841884973b83e7c2547260))

# [1.40.0](https://github.com/maxgfr/ultrasearch/compare/v1.39.2...v1.40.0) (2026-10-10)


### Features

* **cli:** drop sources from a dossier ([18d9ac6](https://github.com/maxgfr/ultrasearch/commit/18d9ac628e4bf18d8ffe2c9131bffdf849da3fe7))

## [1.39.2](https://github.com/maxgfr/ultrasearch/compare/v1.39.1...v1.39.2) (2026-10-10)


### Bug Fixes

* **enrich:** read PubMed and PMC through E-utilities and Europe PMC ([63a80f0](https://github.com/maxgfr/ultrasearch/commit/63a80f0d616329e08a24492554a63da30b9a55c1))

## [1.39.1](https://github.com/maxgfr/ultrasearch/compare/v1.39.0...v1.39.1) (2026-10-10)


### Bug Fixes

* **sources:** refuse and fail on cookie walls, skip index columns ([1f2d7c9](https://github.com/maxgfr/ultrasearch/commit/1f2d7c99178956b0da0e1672a6b5236c4c13294e))

# [1.39.0](https://github.com/maxgfr/ultrasearch/compare/v1.38.1...v1.39.0) (2026-10-10)


### Features

* **modes:** clinical mode with ClinicalTrials.gov and 429 back-off ([15b9670](https://github.com/maxgfr/ultrasearch/commit/15b96707350cc966e1189d626810c19d7291188a))

## [1.38.1](https://github.com/maxgfr/ultrasearch/compare/v1.38.0...v1.38.1) (2026-10-09)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([b103832](https://github.com/maxgfr/ultrasearch/commit/b10383252730636b98ad1c82745277e1350cf6e7))

# [1.38.0](https://github.com/maxgfr/ultrasearch/compare/v1.37.6...v1.38.0) (2026-10-08)


### Features

* **skill:** let the agent invoke ultrasearch on request ([a8051dc](https://github.com/maxgfr/ultrasearch/commit/a8051dc0d0c437470c6e21d3a4718f3340cad4de))

## [1.37.6](https://github.com/maxgfr/ultrasearch/compare/v1.37.5...v1.37.6) (2026-10-02)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([1894ead](https://github.com/maxgfr/ultrasearch/commit/1894eaddec58587b585238544cf062db6bb76126))

## [1.37.5](https://github.com/maxgfr/ultrasearch/compare/v1.37.4...v1.37.5) (2026-10-02)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([db41547](https://github.com/maxgfr/ultrasearch/commit/db41547752471335edef1d4009c4ca6c0069f0c4))

## [1.37.4](https://github.com/maxgfr/ultrasearch/compare/v1.37.3...v1.37.4) (2026-10-02)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([2c2aa54](https://github.com/maxgfr/ultrasearch/commit/2c2aa54a67a58101d09c76916951acefc691960a))

## [1.37.3](https://github.com/maxgfr/ultrasearch/compare/v1.37.2...v1.37.3) (2026-10-02)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([f7ef6e8](https://github.com/maxgfr/ultrasearch/commit/f7ef6e8e4b73f23a0a77e40952bbe8d347169d82))

## [1.37.2](https://github.com/maxgfr/ultrasearch/compare/v1.37.1...v1.37.2) (2026-10-02)


### Bug Fixes

* **standards:** relevance re-check for MDN hits ([#40](https://github.com/maxgfr/ultrasearch/issues/40)) ([21e64ff](https://github.com/maxgfr/ultrasearch/commit/21e64ff59a7e05f4c8e20137ab8bdbef4aa3645f))

## [1.37.1](https://github.com/maxgfr/ultrasearch/compare/v1.37.0...v1.37.1) (2026-10-02)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([158330b](https://github.com/maxgfr/ultrasearch/commit/158330b3a2afae4b4a73274a5ddce40179200a27))

# [1.37.0](https://github.com/maxgfr/ultrasearch/compare/v1.36.5...v1.37.0) (2026-10-02)


### Bug Fixes

* **browser:** render only what the engine skips, and never cut a shared browser ([54763e7](https://github.com/maxgfr/ultrasearch/commit/54763e7d261788c85662349b279ccba9fd9bd81b)), closes [#38](https://github.com/maxgfr/ultrasearch/issues/38)
* **browser:** wait for a closing browser, and cap ingest's 402 renders ([1550327](https://github.com/maxgfr/ultrasearch/commit/1550327d164659a0ea12c3c251800d380d084ffb)), closes [#38](https://github.com/maxgfr/ultrasearch/issues/38)


### Features

* **browser:** make the browser rung a default part of retrieval ([1675543](https://github.com/maxgfr/ultrasearch/commit/16755433c6630d948893d4ba8c5a79cda19f957c)), closes [#38](https://github.com/maxgfr/ultrasearch/issues/38)

## [1.36.5](https://github.com/maxgfr/ultrasearch/compare/v1.36.4...v1.36.5) (2026-10-02)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([9c37e55](https://github.com/maxgfr/ultrasearch/commit/9c37e55a96a5516537dacc5e0099ec5d5507400b))

## [1.36.4](https://github.com/maxgfr/ultrasearch/compare/v1.36.3...v1.36.4) (2026-10-02)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([6437b86](https://github.com/maxgfr/ultrasearch/commit/6437b863467975c99d883ec5cbcf36b6be413d7a))

## [1.36.3](https://github.com/maxgfr/ultrasearch/compare/v1.36.2...v1.36.3) (2026-10-02)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([ffad7f1](https://github.com/maxgfr/ultrasearch/commit/ffad7f18dfb7234786b57711ff242ffa28a5e62b))

## [1.36.2](https://github.com/maxgfr/ultrasearch/compare/v1.36.1...v1.36.2) (2026-10-02)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([2f16a52](https://github.com/maxgfr/ultrasearch/commit/2f16a529776b3bd45861bf63f7bc63b79e3bc0a0))

## [1.36.1](https://github.com/maxgfr/ultrasearch/compare/v1.36.0...v1.36.1) (2026-10-01)


### Bug Fixes

* align the codes list gather prints ([3e07cad](https://github.com/maxgfr/ultrasearch/commit/3e07cadda78c79598ed392e35a7cd3d9ab8c6004)), closes [#35](https://github.com/maxgfr/ultrasearch/issues/35)

# [1.36.0](https://github.com/maxgfr/ultrasearch/compare/v1.35.10...v1.36.0) (2026-10-01)


### Bug Fixes

* quote a site's name in the reddit query ([782dc06](https://github.com/maxgfr/ultrasearch/commit/782dc06b26a542459fc67d8749204beaa71a4e08))
* read a bare word after a code keyword as a brand ([60cde67](https://github.com/maxgfr/ultrasearch/commit/60cde6720867b2ef7268088b9795e8c4ece898cf))
* take no text code from a page that never names the merchant ([8610c5e](https://github.com/maxgfr/ultrasearch/commit/8610c5e8bab16a290d84997d77c94bf05ace2b82))
* trust a merchant's own page, refuse a truncated code ([699037a](https://github.com/maxgfr/ultrasearch/commit/699037a8a763f189a7e7eda339980ef297f43e7d))


### Features

* add codes extractor ([da8c124](https://github.com/maxgfr/ultrasearch/commit/da8c124c0e1889fa442fbd9e0754e5c84c31743a))
* add deals mode and find_coupons prompt ([f88f83a](https://github.com/maxgfr/ultrasearch/commit/f88f83ab8dfb9febe88ed5f60dd4faee3504070d))
* add pepper backend ([fbe6c4b](https://github.com/maxgfr/ultrasearch/commit/fbe6c4b01c776ae243c11225d5c8bd8973f6efa0))
* add reddit backend ([c357fd7](https://github.com/maxgfr/ultrasearch/commit/c357fd7ad39936c5003c59d9bc9633f8494a549a))
* hand back the codes to try at the end of a deals run ([83c47f9](https://github.com/maxgfr/ultrasearch/commit/83c47f9af875557d6320ede571e005fd136af3b6))

## [1.35.10](https://github.com/maxgfr/ultrasearch/compare/v1.35.9...v1.35.10) (2026-09-30)


### Bug Fixes

* tell the SearXNG probe whether the base was named ([022773f](https://github.com/maxgfr/ultrasearch/commit/022773fbda63a026284ba2ff433c7d5b160d111a))

## [1.35.9](https://github.com/maxgfr/ultrasearch/compare/v1.35.8...v1.35.9) (2026-09-13)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([1cbaed6](https://github.com/maxgfr/ultrasearch/commit/1cbaed6302bf2338f6be8dc0a148936dd4d4a57f))

## [1.35.8](https://github.com/maxgfr/ultrasearch/compare/v1.35.7...v1.35.8) (2026-09-10)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([7e131c9](https://github.com/maxgfr/ultrasearch/commit/7e131c99fae8d4737bb41b98a1c5f5a78764db8d))

## [1.35.7](https://github.com/maxgfr/ultrasearch/compare/v1.35.6...v1.35.7) (2026-09-09)


### Bug Fixes

* **skills:** preserve manual invocation across agent hosts ([c461ff5](https://github.com/maxgfr/ultrasearch/commit/c461ff5d70641ace9727e68244d35ad3f5843885))

## [1.35.6](https://github.com/maxgfr/ultrasearch/compare/v1.35.5...v1.35.6) (2026-09-09)


### Bug Fixes

* consume shared HTML documentation citation support ([9f31fc1](https://github.com/maxgfr/ultrasearch/commit/9f31fc196ceeb37398488dc4d12aae94e2e9bf81))
* keep report validation bound to its evidence directory ([d6620ec](https://github.com/maxgfr/ultrasearch/commit/d6620ecea889110dd82f68eb5a80ff36b167407d))
* reject ambiguous source identities before citation checks ([ad8e6f8](https://github.com/maxgfr/ultrasearch/commit/ad8e6f8aac3b6fa73bc2acbc61c9735e9997879f))
* retain human-readable HTML API documentation as citable sources ([c5f0830](https://github.com/maxgfr/ultrasearch/commit/c5f083066d54b322b1286233f737b267da8027a3))

## [1.35.5](https://github.com/maxgfr/ultrasearch/compare/v1.35.4...v1.35.5) (2026-09-09)


### Bug Fixes

* réépingler webindex après harmonisation du chemin d’orchestration ([b7810db](https://github.com/maxgfr/ultrasearch/commit/b7810db37ef47d19bebc8b4a009f0cab46873bf5))

## [1.35.4](https://github.com/maxgfr/ultrasearch/compare/v1.35.3...v1.35.4) (2026-09-08)


### Bug Fixes

* **engine:** update shared engines and maintenance tool ([ebc8aad](https://github.com/maxgfr/ultrasearch/commit/ebc8aadc2b4bcb33f04f1dd41764d247fa1099c9))

## [1.35.3](https://github.com/maxgfr/ultrasearch/compare/v1.35.2...v1.35.3) (2026-09-08)


### Bug Fixes

* **engine:** separate workflow maintenance from automatic repins ([85a823d](https://github.com/maxgfr/ultrasearch/commit/85a823d0bb37fb40603216b2a6b4d54c05ff27c9))

## [1.35.2](https://github.com/maxgfr/ultrasearch/compare/v1.35.1...v1.35.2) (2026-09-08)


### Bug Fixes

* **engine:** unify pins, repins and shared engine adapters ([7d98d59](https://github.com/maxgfr/ultrasearch/commit/7d98d590a1947c84611f70e53ccc911019cc52b6))
* **engine:** unify pins, repins and shared engine adapters ([521ec76](https://github.com/maxgfr/ultrasearch/commit/521ec76104eb830dd405e6533664c14f9e0fe595))

## [1.35.1](https://github.com/maxgfr/ultrasearch/compare/v1.35.0...v1.35.1) (2026-09-07)


### Bug Fixes

* bind current worklists and exclude passage metadata from evidence ([79d2fe4](https://github.com/maxgfr/ultrasearch/commit/79d2fe45d545cc2df755dab65caaa617878299f0))

# [1.35.0](https://github.com/maxgfr/ultrasearch/compare/v1.34.1...v1.35.0) (2026-09-07)


### Features

* harden verification, add workflows and require explicit skill invocation ([b1be8d8](https://github.com/maxgfr/ultrasearch/commit/b1be8d829aaaa599aa3589f9f07981d5fe96d1c2))

## [1.34.1](https://github.com/maxgfr/ultrasearch/compare/v1.34.0...v1.34.1) (2026-09-07)


### Bug Fixes

* Update README to remove redundant installation note ([f71efce](https://github.com/maxgfr/ultrasearch/commit/f71efceb77c97d8248aaec05d4bf6fcd8460c396))

# [1.34.0](https://github.com/maxgfr/ultrasearch/compare/v1.33.1...v1.34.0) (2026-09-04)


### Features

* **engine:** re-pin vendored engines ([e4569ed](https://github.com/maxgfr/ultrasearch/commit/e4569edd8e367f11952a1a3cb68d925df356c73c))

## [1.33.1](https://github.com/maxgfr/ultrasearch/compare/v1.33.0...v1.33.1) (2026-09-03)


### Bug Fixes

* **docs:** keep MCP tool inventory in sync ([#19](https://github.com/maxgfr/ultrasearch/issues/19)) ([548cf97](https://github.com/maxgfr/ultrasearch/commit/548cf97e012b9a604810139a79c2858c71bb8b78))

# [1.33.0](https://github.com/maxgfr/ultrasearch/compare/v1.32.1...v1.33.0) (2026-09-03)


### Features

* **engine:** re-pin vendored engines ([d5ee761](https://github.com/maxgfr/ultrasearch/commit/d5ee761577ea639efe548f48c500b7ebe0288178))

## [1.32.1](https://github.com/maxgfr/ultrasearch/compare/v1.32.0...v1.32.1) (2026-09-03)


### Bug Fixes

* **gather:** keep wayback provenance when an alternate is served from the cache ([382666f](https://github.com/maxgfr/ultrasearch/commit/382666fab950d24b5617cb80d60d9788aa0a8792))


### Performance Improvements

* **check:** parse REPORT once and read each cited extract once ([b47366c](https://github.com/maxgfr/ultrasearch/commit/b47366c63fb989cedee8406d3c890006953812bb))
* **enrich:** read and write the dossier index once per ingest batch ([edfa96e](https://github.com/maxgfr/ultrasearch/commit/edfa96ec74fff4a691a362f25358b6d4e9c9171a))
* **gather:** fold wayback rescues into the hydrate cache and dedupe fetches in flight ([2638bd1](https://github.com/maxgfr/ultrasearch/commit/2638bd1f61350ec91f4d41bde771f557c393efb6))
* **generic:** fetch explicit urls in parallel through the cached fetcher ([596daca](https://github.com/maxgfr/ultrasearch/commit/596daca0b90c97d7a02c00f87d90ce03d278980d))
* **relink:** repair in memory and write the index once ([c3850d2](https://github.com/maxgfr/ultrasearch/commit/c3850d2184ccba66315931373d03da225642a2bc))
* **render:** load the context only when a writer runs ([4f5b611](https://github.com/maxgfr/ultrasearch/commit/4f5b611842f1c0c754a92a81a7f0fdd6d5bf4d02))
* **render:** load the dossier context once for html and markdown ([341f075](https://github.com/maxgfr/ultrasearch/commit/341f0753275f9994b1703fcccb27c66651d49a6b))
* **services:** probe only what the caller needs, in parallel ([6238ee8](https://github.com/maxgfr/ultrasearch/commit/6238ee8c3f695e2b5c3d325d1072a985609e465f))
* **verify:** digest only the pairs that survive the cap and shard ([950aff7](https://github.com/maxgfr/ultrasearch/commit/950aff79a36fb75febc28c7ec979842abc53dc21))

# [1.32.0](https://github.com/maxgfr/ultrasearch/compare/v1.31.0...v1.32.0) (2026-09-02)


### Features

* **engine:** re-pin vendored engines ([6167518](https://github.com/maxgfr/ultrasearch/commit/61675188b68eae23eec72240dcc92207e068da2c))

# [1.31.0](https://github.com/maxgfr/ultrasearch/compare/v1.30.0...v1.31.0) (2026-08-31)


### Features

* **engine:** re-pin vendored engines ([2198156](https://github.com/maxgfr/ultrasearch/commit/2198156c242bf2d262dd14d60bd89adc08aa2dc5))

# [1.30.0](https://github.com/maxgfr/ultrasearch/compare/v1.29.1...v1.30.0) (2026-08-26)


### Features

* **engine:** re-pin vendored engines ([9c17e83](https://github.com/maxgfr/ultrasearch/commit/9c17e83b136ff975b99918eea026af0d1269bd8f))

## [1.29.1](https://github.com/maxgfr/ultrasearch/compare/v1.29.0...v1.29.1) (2026-08-25)


### Bug Fixes

* make ultrasearch compatible with Codex ([ae62370](https://github.com/maxgfr/ultrasearch/commit/ae623708d5e9d25b0bff878b4799a88734c57104))

# [1.29.0](https://github.com/maxgfr/ultrasearch/compare/v1.28.0...v1.29.0) (2026-08-22)


### Features

* **engine:** re-pin vendored engines ([e8c0f1e](https://github.com/maxgfr/ultrasearch/commit/e8c0f1e21b5911b329ec91f2db55a7f6cb84e299))

# [1.28.0](https://github.com/maxgfr/ultrasearch/compare/v1.27.0...v1.28.0) (2026-08-10)


### Bug Fixes

* **build:** regenerate the example dossier before diffing it ([376d900](https://github.com/maxgfr/ultrasearch/commit/376d900309605a1efaefb781fee763c9718073b6))


### Features

* **engine:** re-pin webindex to v1.18.1 ([c44639e](https://github.com/maxgfr/ultrasearch/commit/c44639e38cc12a43495fc934925e39fd0c34b800))

# [1.27.0](https://github.com/maxgfr/ultrasearch/compare/v1.26.0...v1.27.0) (2026-08-10)


### Features

* **engine:** re-pin vendored engines ([efb9709](https://github.com/maxgfr/ultrasearch/commit/efb970991ec7ef519b7a8fc0ca0e13e435c291fb))

# [1.26.0](https://github.com/maxgfr/ultrasearch/compare/v1.25.2...v1.26.0) (2026-08-10)


### Features

* **engine:** adopt webindex v1.15's harness layer ([65f2693](https://github.com/maxgfr/ultrasearch/commit/65f269393008dabb7692a88068c3e4f9273c072b))

## [1.25.2](https://github.com/maxgfr/ultrasearch/compare/v1.25.1...v1.25.2) (2026-08-09)


### Bug Fixes

* **engine:** ship the v1.14.0 extraction fixes to installed skills ([db476d6](https://github.com/maxgfr/ultrasearch/commit/db476d6544685b8775124b5d35d30bc7c95b88bd))


### Reverts

* **engine:** do not vendor the engine's reference docs ([2e39463](https://github.com/maxgfr/ultrasearch/commit/2e3946329438dc9d71247a67a57106e54ab2133a))

## [1.25.1](https://github.com/maxgfr/ultrasearch/compare/v1.25.0...v1.25.1) (2026-08-09)


### Bug Fixes

* **gate:** count ./engine.js imports, and see unexported shadows ([1710ce0](https://github.com/maxgfr/ultrasearch/commit/1710ce01ca054b8cc35e636251b650017bfb24ea))

# [1.25.0](https://github.com/maxgfr/ultrasearch/compare/v1.24.0...v1.25.0) (2026-08-08)


### Features

* **engine:** re-pin vendored engines ([68fde37](https://github.com/maxgfr/ultrasearch/commit/68fde370c63d214124fdf1c8047e8763ebe0efd4))

# [1.24.0](https://github.com/maxgfr/ultrasearch/compare/v1.23.0...v1.24.0) (2026-08-08)


### Features

* **engine:** re-pin vendored engines ([c0d139c](https://github.com/maxgfr/ultrasearch/commit/c0d139caa3b727b8ceab687220dd7144e17e1a75))

# [1.23.0](https://github.com/maxgfr/ultrasearch/compare/v1.22.1...v1.23.0) (2026-08-07)


### Features

* **pdf:** read scanned PDFs with copyable-pdf, the ladder's OCR rung ([cee188d](https://github.com/maxgfr/ultrasearch/commit/cee188d3bbfd8f5ad9188341a720b2bc5e206a6e))

## [1.22.1](https://github.com/maxgfr/ultrasearch/compare/v1.22.0...v1.22.1) (2026-08-07)


### Bug Fixes

* **pdf,doc:** pin the npx extractor rungs instead of floating on latest ([1087e4c](https://github.com/maxgfr/ultrasearch/commit/1087e4c1698a3fdaa8dbb264466a4a13aa12a4eb))

# [1.22.0](https://github.com/maxgfr/ultrasearch/compare/v1.21.0...v1.22.0) (2026-08-07)


### Features

* **doc,ingest:** read office documents instead of citing their bytes ([69cd482](https://github.com/maxgfr/ultrasearch/commit/69cd482d5b447be7e95dc627f2552381f157f237))

# [1.21.0](https://github.com/maxgfr/ultrasearch/compare/v1.20.0...v1.21.0) (2026-08-04)


### Features

* **search:** put --per-source in the max ceiling, and purge the stale trust docs ([3b85caf](https://github.com/maxgfr/ultrasearch/commit/3b85caf42dc5b3ab5b14464656c88d24d94d8b16))

# [1.20.0](https://github.com/maxgfr/ultrasearch/compare/v1.19.1...v1.20.0) (2026-08-04)


### Features

* **gather:** no FETCH budget by default — --max-sources becomes opt-in ([9d356ff](https://github.com/maxgfr/ultrasearch/commit/9d356ff2e46254ba5f555f9ca7846fd5a8c4aa02))

## [1.19.1](https://github.com/maxgfr/ultrasearch/compare/v1.19.0...v1.19.1) (2026-08-04)


### Bug Fixes

* **gather:** say when discovery found more candidates than the run fetched ([80e154b](https://github.com/maxgfr/ultrasearch/commit/80e154b57f9cb49fd9f561bc77df1ff00dcf8ea9))

# [1.19.0](https://github.com/maxgfr/ultrasearch/compare/v1.18.0...v1.19.0) (2026-08-04)


### Features

* **rank:** order for diversity, and report source facts instead of verdicts ([51503e4](https://github.com/maxgfr/ultrasearch/commit/51503e43b6e14736ec4aaec0339177ee0b467f94))

# [1.18.0](https://github.com/maxgfr/ultrasearch/compare/v1.17.1...v1.18.0) (2026-08-04)


### Features

* **websearch:** make the harness WebSearch the primary discovery engine ([69565df](https://github.com/maxgfr/ultrasearch/commit/69565df06c4277625eb5d0b1594e59a9ad142e19)), closes [#6](https://github.com/maxgfr/ultrasearch/issues/6)

## [1.17.1](https://github.com/maxgfr/ultrasearch/compare/v1.17.0...v1.17.1) (2026-08-03)


### Bug Fixes

* **searxng:** say when the instance is throttled, not that the query is empty ([96ad889](https://github.com/maxgfr/ultrasearch/commit/96ad889230c14ae1476fa547b87819c73d71e31b))

# [1.17.0](https://github.com/maxgfr/ultrasearch/compare/v1.16.0...v1.17.0) (2026-08-03)


### Features

* **pdf,services:** extractor ladder, and actually use SearXNG/Firecrawl ([d2447b2](https://github.com/maxgfr/ultrasearch/commit/d2447b26b6cdbf965db229567c04cc6fe452185b))

# [1.16.0](https://github.com/maxgfr/ultrasearch/compare/v1.15.0...v1.16.0) (2026-08-02)


### Features

* **relink:** expose it over MCP, and let the agent reconstruct a page ([261ffb6](https://github.com/maxgfr/ultrasearch/commit/261ffb62e7f3675456e909c2f46548bb87047197))

# [1.15.0](https://github.com/maxgfr/ultrasearch/compare/v1.14.0...v1.15.0) (2026-08-02)


### Features

* **sources:** cite pages, never API endpoints, and refuse anti-bot walls ([9dc4fe4](https://github.com/maxgfr/ultrasearch/commit/9dc4fe45bb6f5311e8b4bac2971848d1ec1885a6))

# [1.14.0](https://github.com/maxgfr/ultrasearch/compare/v1.13.0...v1.14.0) (2026-08-02)


### Features

* **cli:** run without touching the disk via --stdout ([94a55c5](https://github.com/maxgfr/ultrasearch/commit/94a55c5f7027191a2d406e679ac7ccc57b92b1e0))

# [1.13.0](https://github.com/maxgfr/ultrasearch/compare/v1.12.0...v1.13.0) (2026-07-29)


### Features

* **mcp:** serve ultrasearch over the Model Context Protocol ([be0d4ce](https://github.com/maxgfr/ultrasearch/commit/be0d4ceb40c2d5cf915ba278342ed8e041fcb9f8))

# [1.12.0](https://github.com/maxgfr/ultrasearch/compare/v1.11.0...v1.12.0) (2026-07-28)


### Features

* **firecrawl:** add self-hosted Firecrawl extraction and search ([dfaa736](https://github.com/maxgfr/ultrasearch/commit/dfaa736864f612db1219664c79d855407dd5ac02))

# [1.11.0](https://github.com/maxgfr/ultrasearch/compare/v1.10.0...v1.11.0) (2026-07-25)


### Bug Fixes

* **engine:** replace literal NUL separators with escapes, and guard against them ([8d984d0](https://github.com/maxgfr/ultrasearch/commit/8d984d0f80a9f095fedf074f610c0e79a504d974))


### Features

* **gather:** report what retrieval missed, and stop losing recall silently ([c031424](https://github.com/maxgfr/ultrasearch/commit/c031424bb94b8d2e1bba5a8de131b7891dc13c6c))
* make the ultrasearch skill a reference-grade artifact ([4090b8e](https://github.com/maxgfr/ultrasearch/commit/4090b8eae4d7fc213085e71984953c93321a4edf))

# [1.10.0](https://github.com/maxgfr/ultrasearch/compare/v1.9.3...v1.10.0) (2026-07-12)


### Features

* **gather:** fail loudly on an empty dossier instead of the happy next-steps ([043c810](https://github.com/maxgfr/ultrasearch/commit/043c810ffa3403eff763c44f167526d4d8e28936))

## [1.9.3](https://github.com/maxgfr/ultrasearch/compare/v1.9.2...v1.9.3) (2026-07-12)


### Bug Fixes

* **check:** table header rows are structure, not unsourced claims ([9f850c7](https://github.com/maxgfr/ultrasearch/commit/9f850c7ef70067c849b0990702cf6a397e75440e))

## [1.9.2](https://github.com/maxgfr/ultrasearch/compare/v1.9.1...v1.9.2) (2026-07-10)


### Bug Fixes

* **check:** fail closed when a cited claim's verdict is dropped (deep exit gate) ([50383bc](https://github.com/maxgfr/ultrasearch/commit/50383bc9d9ba70ae30550e869b77815b4dd579ee))
* **plan:** keep auto-generated sub-questions grammatical for clausal question forms ([03feced](https://github.com/maxgfr/ultrasearch/commit/03feced7d5165181e7f957d2861aefafe939e730))

## [1.9.1](https://github.com/maxgfr/ultrasearch/compare/v1.9.0...v1.9.1) (2026-07-09)


### Bug Fixes

* **orchestrate:** verified review findings — fail-closed fold, shell-safe emission, per-phase fan-out floor ([#12](https://github.com/maxgfr/ultrasearch/issues/12)) ([36a2f30](https://github.com/maxgfr/ultrasearch/commit/36a2f3060800a6601dc62457b60b31831fb3baed))

# [1.9.0](https://github.com/maxgfr/ultrasearch/compare/v1.8.0...v1.9.0) (2026-07-09)


### Features

* **orchestrate:** standard-depth orchestration by default — gather/verify fan-out (family round) ([#11](https://github.com/maxgfr/ultrasearch/issues/11)) ([7771428](https://github.com/maxgfr/ultrasearch/commit/77714283295cf38f41bca91bdf3ca852281d9f17))

# [1.8.0](https://github.com/maxgfr/ultrasearch/compare/v1.7.2...v1.8.0) (2026-07-08)


### Features

* implement eval-round feedback + brainstorm clarity gate ([18a727f](https://github.com/maxgfr/ultrasearch/commit/18a727f5c686a6de99bc430e022eb3a066f79a88))

## [1.7.2](https://github.com/maxgfr/ultrasearch/compare/v1.7.1...v1.7.2) (2026-07-07)


### Bug Fixes

* **engine:** harden parsers, isolate render inline formatting, guard the grounding gate ([5e05722](https://github.com/maxgfr/ultrasearch/commit/5e05722c4f77d26fd3f01ebed196c24a0f47c275))

## [1.7.1](https://github.com/maxgfr/ultrasearch/compare/v1.7.0...v1.7.1) (2026-07-07)


### Bug Fixes

* **backends:** stop silent data-loss + guard missing-field edge cases ([bd82528](https://github.com/maxgfr/ultrasearch/commit/bd82528f975dd868719cf72683fa4948a2f66177))

# [1.7.0](https://github.com/maxgfr/ultrasearch/compare/v1.6.0...v1.7.0) (2026-07-07)


### Features

* **engine:** P0 robustness & performance hardening ([2aaaf5b](https://github.com/maxgfr/ultrasearch/commit/2aaaf5b71ca62400ff3bc9ca66d7ba96971e2a24))
* **engine:** P1 power — dblp backend, Wayback rescue, opt-in fetch cache ([d9c12bc](https://github.com/maxgfr/ultrasearch/commit/d9c12bcb84481ac7c7d1608ee52169704ec29a11))

# [1.6.0](https://github.com/maxgfr/ultrasearch/compare/v1.5.3...v1.6.0) (2026-07-04)


### Features

* **report:** merge REPORT and FULL tiers into one complete report ([083d3de](https://github.com/maxgfr/ultrasearch/commit/083d3de1c2a1a7fb62d69ff23f9b9f0a7045d8d3))

## [1.5.3](https://github.com/maxgfr/ultrasearch/compare/v1.5.2...v1.5.3) (2026-07-02)


### Bug Fixes

* **cli:** complete --help, remove dead --fresh/--verbose, single-source web-engine values ([bda0979](https://github.com/maxgfr/ultrasearch/commit/bda0979216db79996bec20c1801d3e6c876727aa))
* **skill:** de-duplicate SKILL.md, anchor paths for installed skills, tighten description; gate doc↔CLI flag drift ([eb24b30](https://github.com/maxgfr/ultrasearch/commit/eb24b30da5d1a42e00109fadcf8156276903903d)), closes [Walkthrou#probe](https://github.com/Walkthrou/issues/probe)
* **skill:** harden drift gate & make every snippet installed-skill-safe (review findings) ([f8568a0](https://github.com/maxgfr/ultrasearch/commit/f8568a001428afc29842da103112b96c7231b8e0))

## [1.5.2](https://github.com/maxgfr/ultrasearch/compare/v1.5.1...v1.5.2) (2026-06-28)


### Bug Fixes

* **skill:** restore learn/startup/deep NL triggers in ultrasearch description (≤1024) ([848f0f9](https://github.com/maxgfr/ultrasearch/commit/848f0f9d75e86c005396de6094184ab98a3a2644))

## [1.5.1](https://github.com/maxgfr/ultrasearch/compare/v1.5.0...v1.5.1) (2026-06-28)


### Bug Fixes

* **skill:** package under skills/ultrasearch/ so `skills add` installs the whole skill ([8b9fb7a](https://github.com/maxgfr/ultrasearch/commit/8b9fb7a879e471d0ab9ad7f6a7973b87209bceba))

# [1.5.0](https://github.com/maxgfr/ultrasearch/compare/v1.4.0...v1.5.0) (2026-06-27)


### Features

* language-aware multi-page web search + consolidated markdown report ([882fa30](https://github.com/maxgfr/ultrasearch/commit/882fa300ea2ba05a0093290ae52f406fe602b786))

# [1.4.0](https://github.com/maxgfr/ultrasearch/compare/v1.3.0...v1.4.0) (2026-06-16)


### Bug Fixes

* **backends:** decode HTML entities and strip markup in Wikipedia/Crossref/Europe PMC ([b12e0ff](https://github.com/maxgfr/ultrasearch/commit/b12e0ff29667480d1f2588b2d5e4b2026eba24a1)), closes [#039](https://github.com/maxgfr/ultrasearch/issues/039)


### Features

* deep-research subagent orchestration + robustness signals ([479cb96](https://github.com/maxgfr/ultrasearch/commit/479cb969878c21d9a0d44e5bed0f3efbf89a304e))

# [1.3.0](https://github.com/maxgfr/ultrasearch/compare/v1.2.0...v1.3.0) (2026-06-15)


### Features

* deep research tier — decompose, merge, adversarial verify ([#5](https://github.com/maxgfr/ultrasearch/issues/5)) ([f0c49b9](https://github.com/maxgfr/ultrasearch/commit/f0c49b92bf113dbee0fa00d0508ca2909c461c29))

# [1.2.0](https://github.com/maxgfr/ultrasearch/compare/v1.1.0...v1.2.0) (2026-06-13)


### Features

* maximize search quality (BM25F, multi-engine cascade, full-text extraction) ([900c771](https://github.com/maxgfr/ultrasearch/commit/900c77157583215ed1825a3fd7c41ef2c154e558))

# [1.1.0](https://github.com/maxgfr/ultrasearch/compare/v1.0.0...v1.1.0) (2026-06-13)


### Features

* exhaustiveness upgrade — query variants, content re-rank, more backends; harden grounding gate ([997ef2a](https://github.com/maxgfr/ultrasearch/commit/997ef2a8259709745a044d9ede3722f60773717d))

# 1.0.0 (2026-06-13)


### Features

* ultrasearch — keyless web-research skill with grounded, tiered reports ([80f8b9c](https://github.com/maxgfr/ultrasearch/commit/80f8b9ccca036bc870b2c537951c5dbc01c0aac4))
