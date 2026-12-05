# طراحی skill `nexload-way` — آموزش قواعد nexload به agentها

> وضعیت: پیش‌نویس برای تأیید. قواعد خودشان در `2026-12-05-nexload-coding-rules-draft.md` هستند. این سند فقط می‌گوید آن قواعد چطور به agent می‌رسند و چطور اجرا می‌شوند.

## هدف و چرایی

- هر agent (Claude Code، Codex، Cursor، opencode، Pi) در هر پروژه‌ای که روش nexload را می‌خواهد، فایل را با نقش و جای درست بسازد، helper را روی پلهٔ درست نردبان CD-08 بگذارد و پیش از «تمام شد» خودش را بسنجد.
- هزینهٔ token کم بماند. خود سند قواعد حدود ۸۰ تا ۱۰۰ هزار token است و هرگز به agent داده نمی‌شود.
- قاعده یک منبع داشته باشد. امروز همان قاعده در چند skill با شدت‌های متفاوت نوشته شده و `nexload-code` و `nexload-react` با سند تناقض دارند.

## اهداف، غیراهداف، ضدهدف

- **هدف:** یک skill، یک manifest، یک checker مشترک بین lint و CLI، یک بلوک کوتاه همیشه‌لودشده.
- **غیرهدف:** generator CLI برای ساخت فایل (رویکرد ج رد شد). مهاجرت پروژه‌های موجود روی سیستم.
- **ضدهدف:** skill که قاعدهٔ lint‌شده را دوباره به نثر توضیح دهد؛ دو پیاده‌سازی از یک قاعده؛ checkی که اجرا نشده و «pass» گزارش شود.

## رویکردها

| رویکرد | خلاصه | نتیجه |
|---|---|---|
| الف. یک skill مسیریاب با reference تنبل | بدنهٔ کوچک، هر دسته قاعده یک reference، بیشترین بار روی lint | **انتخاب شد** (امتیاز ۸/۷/۸/۷: token، پیروی، نگهداری، قابلیت حمل) |
| ب. چند skill وظیفه‌محور | `nexload-structure` + `nexload-verify` + بازنویسی `nexload-code` و `nexload-react` | رد شد (۶/۶/۶/۶): برای مورد اصلی شما دو skill هم‌زمان لود می‌شوند، skill verify کمتر trigger می‌شود، چهار بدنه باید با یک manifest هم‌گام بمانند |

از ب این‌ها به الف پیوند خورد: سه قاعدهٔ پایه در بلوک همیشه‌لودشده، جدول کامل نردبان در بدنهٔ skill، جدول red flag، رفتار `verify` (فقط diff، ابزار غایب = «not run»)، دستور `suggest`، گام ۰ در `payload-feature-workflow`.

## تصمیم‌های گرفته‌شده

| شناسه | تصمیم |
|---|---|
| D-18 | فایل `_` = بیش از ۱۵ خط **و** پیچیدگی مستقل؛ سقف کل فایل حدود ۲۵۰ خط |
| D-19 | `nexload-code` و `nexload-react` در `nexload-way` ادغام و حذف می‌شوند |
| D-20 | skill و bin `nexload-doctrine` داخل `@nexload-sdk/eslint-config` منتشر می‌شوند |
| D-21 | اول skill با متن قواعد؛ متن هر قاعدهٔ lint‌شده خودکار حذف می‌شود |
| D-22 | پروژه‌های موجود دست نمی‌خورند؛ صفحهٔ مهاجرت big-bang در `apps/docs` |
| D-23 | `clean-code`، `clean-architecture`، `codebase-design`، `implementation-design-patterns` از `.agents/skills` و `skills-lock.json` حذف می‌شوند |

## طراحی

### ۱. منبع واحد حقیقت

شناسهٔ قاعده (`ST-06`) کلید اتصال همه‌چیز است. هر دانسته یک مالک دارد:

1. **سند فارسی:** فقط چرایی و تصمیم‌ها. agent آن را لود نمی‌کند.
2. **`tools/eslint-config/src/doctrine/manifest.ts`** (اعتبارسنجی با Zod، export در `@nexload-sdk/eslint-config/doctrine` و `dist/doctrine.manifest.json`):
   - `roles[]`، `srcRoots[]`، `abbreviations[]` (`comp`، `util`)
   - فهرست فایل‌های فریم‌ورکی که `export default` دارند
   - `thresholds: { localUnitMaxLines: 15, fileMaxLines: 250 }`
   - `rules[]: { id, titleEn, fixHint, severity, enforcedBy: "eslint:<rule>" | "enola:<constraint>" | "skill" | "review", reference }`
3. **`tools/eslint-config/src/doctrine/check.ts`:** تنها پیاده‌سازی checker. مصرف‌کننده‌ها:
   - قواعد سفارشی ESLint: `nexload/file-role`، `nexload/no-folder-repeat`، `nexload/private-import`، `nexload/local-unit-size`
   - قواعد پیکربندی‌شده از داده‌های manifest: `no-default-export` با override، و `no-restricted-syntax` روی `SwitchStatement`
   - bin `nexload-doctrine`
   - bundle تک‌فایلی `scripts/doctrine.mjs` داخل skill
4. **پیکربندی enola:** از `srcRoots` و قواعد `enola:*` manifest تولید می‌شود.
5. **`scripts/skills/gen-doctrine.mjs`:** این‌ها را تولید می‌کند:
   - `roles.md` و `rule-index.md`
   - `scripts/doctrine.mjs`
   - `docs/skills/ENGINEERING-STANDARDS.md`
   - `apps/docs/.../standards/file-structure.mdx`
   - بلوک‌های `<!-- gen -->` در referenceهای دست‌نویس

   خروجی‌ها **commit می‌شوند**، چون `npx skills add` از GitHub می‌خواند، نه از tarball. هر فایل تولیدشده سرتیتر «GENERATED, do not edit» دارد.

پیام هر خطای lint و CLI با شناسه شروع می‌شود: `[ST-06] ... ; fix -> references/structure.md`. خود پیام خطا هم آموزش می‌دهد.

### ۲. skill `nexload-way`

- **مسیر:** `skills/nexload/way/`
- **frontmatter:** `metadata.package: "@nexload-sdk/eslint-config"`، `audience: consumer`
- **description** (کمتر از ۳۵۰ نویسه، الگوی `logger`):
  > MUST load before writing or refactoring TypeScript or React in a project that follows the nexload way: creating, naming, moving or splitting a file, module, component or helper; extracting repeated code; exports; branching on a union or status. Picks the file role, module location and helper rung.
- **بدنهٔ `SKILL.md`:** حداکثر حدود ۱۰۰۰ token. هر چیزی که تصمیم‌گیری لازم دارد در ۴۵ خط اول است:
  1. شش قاعدهٔ پایه، هر کدام یک خط:
     - نقش فقط از جدول بسته می‌آید. اگر هیچ نقشی جور نبود، agent می‌ایستد و می‌پرسد.
     - `<what>` اسم پوشه را تکرار نمی‌کند و اسم export زمینه را برمی‌گرداند.
     - `export default` ممنوع است.
     - `match().exhaustive()`.
     - ماژول‌ها مستقل از stack هستند و درخت فریم‌ورک فقط re-export می‌کند.
     - لایه، فایل یا کد `shared/` بدون مصرف‌کنندهٔ دوم واقعی ساخته نمی‌شود.
  2. جدول کامل نردبان CD-08:
     - شرط هر پله
     - تعریف «پیچیدگی مستقل»
     - ترکیب UI
     - نسخهٔ غیر UI
     - مثال `Row` / `OrderSummary`
  3. red flagها، هر کدام یک خط: `utils/`، `_parts/`، «بعداً لازم می‌شود، بفرست `shared/`»، «default export از قبل بود»، «`switch` این‌جا اشکالی ندارد».
  4. فهرست «کار ← reference» در حدود ۱۲ ردیف. skillهای هم‌جوار با اسم ارجاع داده می‌شوند و متنشان تکرار نمی‌شود: `logger`، `persian`، `payload-*`، `nexload-package`، `nexload-design`.
  5. حلقهٔ verify: نوشتن ← `pnpm exec nexload-doctrine verify` ← رفع هر شناسه ← تکرار.
     - اگر bin نصب نبود: `node <skill-dir>/scripts/doctrine.mjs verify`.
     - گزارش دستورها، exit codeها و موارد «not run».
     - یافتهٔ enola که enforce نشده به کاربر نشان داده می‌شود و تصمیم با کاربر است.
  6. اولویت: اگر مثال skill دیگری با این skill تناقض داشت، این skill برنده است و تناقض گزارش می‌شود.
- **referenceها** (هر کدام حداکثر حدود ۹۰۰ token؛ فقط همانی لود می‌شود که فهرست بگوید):

  | فایل | محتوا |
  |---|---|
  | `roles.md` (تولیدی) | جدول نقش، ریشه‌های `src`، اختصارها، `.server`/`.client`، `_`، آستانه‌ها |
  | `structure.md` | بخش‌های قضاوتی ST: نام ماژول، mount، Payload داخل ماژول، `shared/`، چک‌لیست ماژول تازه، نام تست |
  | `ladder.md` | CD-08 کامل، جفت مثال پلهٔ ۲ و نسخهٔ غیر UI، سقف ۲۵۰ خط، RE-07، ST-14 |
  | `patterns.md` | PM-01..08 |
  | `naming.md` | NM-01..07 |
  | `boundaries.md` | TY + AP + SC بدون تکرار |
  | `errors-async.md` | ER + AS بدون تکرار |
  | `react.md` | RE-01..06 با نام‌گذاری تازه و قرارداد Payload Admin |
  | `testing.md` | TS + ST-10 |
  | `principles.md` | TH + CD-01..07 |
  | `rule-index.md` (تولیدی) | یک خط برای هر شناسه: عنوان، `enforcedBy`، reference |

- **اسکریپت:** `scripts/doctrine.mjs` (تولیدی). دستورها:
  - `names <paths>`
  - `ladder <files>`: نامزدها را علامت می‌زند و برای هر کدام چهار پرسش «پیچیدگی مستقل» را چاپ می‌کند.
  - `suggest <path> [--kind]`: اسم درست فایل و اسم symbol export را برمی‌گرداند.
  - `verify [--base ref]`: پیش‌فرض فقط فایل‌های diff. ترتیب: ESLint ← `names` ← `ladder` ← `enola check`. ابزار غایب «not run» گزارش می‌شود.

  خروجی فقط خطاهاست و در حالت تمیز صفر token.

### ۳. بلوک همیشه‌لودشده (برای `AGENTS.md` پروژهٔ مصرف‌کننده)

```markdown
## Code conventions — MANDATORY

Load the installed `nexload-way` skill before you create, name, move or split a file, module, component or helper, or extract repeated code. Open only the reference its index names.

- File name: `[_]<what>.<role>[.server|.client].<ext>`; `<what>` never repeats the folder name. No `export default` outside framework-mandated files. Branch on unions with `match().exhaustive()`, not `switch`.
- Lint and check messages start with a rule ID (for example `[ST-06]`). Fix the code; never suppress the rule.
- Before reporting done, run `pnpm lint` and `pnpm exec nexload-doctrine verify`. Report any check that did not run as not run.

Install: `npx skills add gecut/nexload-sdk --skill nexload-way` (also at `node_modules/@nexload-sdk/eslint-config/skills/nexload-way/`).
```

adapterهای مسیرمحور (`.cursor/rules/nexload-way.mdc` و `.claude/rules/nexload-way.md` با `paths: src/**`) از همین بلوک تولید می‌شوند و دست‌نویس نیستند.

### ۴. انتشار

`tools/eslint-config` این‌ها را لازم دارد:
- `prepack` با `scripts/skills/pack.mjs`
- `"skills"` در `files`
- `bin.nexload-doctrine`
- یک خط تازه در `.gitignore`: `/tools/*/skills/`

### ۵. CI (افزوده به `pnpm skills:check`)

- تولید دوباره و شکست در صورت diff.
- هر شناسه‌ای که در یک skill آمده باید در manifest وجود داشته باشد.
- هر قاعدهٔ `skill` یا `review` باید بخشی در reference خودش داشته باشد.
- قاعده‌ای که ESLint یا enola اجرا می‌کند فقط به‌صورت خط تولیدی ظاهر می‌شود، نه نثر.
- `doctrine names` روی مسیرهای فایل در بلوک‌های کد **همهٔ** skillها اجرا می‌شود، تا مثال کهنه دوباره وارد نشود.
- تا وقتی سند بازنشسته نشده، شناسه‌های عنوان‌های سند و manifest باید یکی باشند.
- سقف اندازه: `SKILL.md` حدود ۱۰۰۰ token و هر reference حدود ۹۰۰ token.

### ۶. تغییر در skillها و مستندات دیگر

- **حذف:** `skills/nexload/code/`، `skills/nexload/react/`، و چهار skill شخص ثالث (D-23).
- **router** `skills/nexload-sdk`: `nexload-way` اضافه و دو skill حذف‌شده برداشته می‌شوند (قاعدهٔ ۸ در `check.mjs`).
- **`payload-feature-workflow`:** گام ۰ «جای فایل‌ها» با یک خط و `nexload-doctrine suggest`.
- **`nexload-cto-review`:** برای ایرادهای مکانیکی فقط به شناسهٔ خروجی verify ارجاع می‌دهد.
- **متن verify در ۱۴ skill:** فقط یک خط می‌ماند: «Before done: run the nexload-way verify loop».
- **اصلاح مثال‌های کهنه:**
  - `seo/references/integration.md:120` و `:283`
  - `healthcheck-nextjs-routes`
  - `nexload-package/references/public-api-and-exports.md:25`
- **`apps/docs/.../agent-setup-prompt.mdx`:** دستور حذف `eslint-plugin-import` با قاعدهٔ NM-06 نمی‌خواند و اصلاح می‌شود.

### ۷. صفحهٔ مهاجرت big-bang (D-22)

- **مسیر:** `apps/docs/src/content/docs/standards/nexload-way-migration.mdx`، کنار `agent-setup-prompt.mdx`.
- **مخاطب:** کاربری که می‌خواهد یک پروژهٔ قدیمی را یک‌جا به روش nexload ببرد.
- **محتوا:** یک پرامپت کامل و قابل کپی برای agent، که این گام‌ها را به ترتیب دارد:
  1. نصب `@nexload-sdk/eslint-config` و skill.
  2. نقشه‌برداری با enola و ثبت baseline.
  3. ساخت جدول نگاشت «مسیر فعلی ← مسیر تازه» با `nexload-doctrine suggest`، و گرفتن تأیید کاربر روی جدول.
  4. جابه‌جایی فایل‌ها به `src/modules/<feature>/` و `shared/`، همراه با به‌روز کردن همهٔ importها در همان تغییر (ST-06).
  5. تبدیل `export default` به named export، و `switch` به `match`.
  6. اجرای `pnpm lint`، `nexload-doctrine verify`، تست‌ها و `enola check`، و گزارش هر check که اجرا نشد.
  7. commit مرحله‌ای: یک commit برای هر گام، تا بازگشت ممکن باشد.
- **قیدها:** بدون تغییر رفتار؛ هیچ قاعده‌ای suppress نمی‌شود؛ اگر نقش فایل روشن نبود، agent می‌پرسد.
- **پیش‌نمونه:** `docs/prompts/nexload-e-commerce-ecosystem-bigbang.md` (untracked، مال کاربر؛ فقط برای الگو خوانده می‌شود).

### ۸. eval

- `evals/evals.json`: دست‌کم این موارد برای نردبان:
  - کد یک‌باره درون‌خطی می‌ماند.
  - ۱۰ خط سه بار تکرارشده ← `Row` محلی.
  - ۲۰ خط با state ← `_x.comp.tsx`.
  - ماژول دوم ← `shared/ui`.
  - فایل ۲۶۰ خطی ← بیرون بردن بزرگ‌ترین واحد.

  برای هر قاعدهٔ پایه هم یک مورد. هر مورد ۵ بار اجرا می‌شود، اول بدون skill (baseline).
- `evals/trigger-evals.json`: پرسش‌های رفتار React خالص (cleanup در effect، purity) هم باید این skill را trigger کنند، چون `nexload-react` حذف شده است.

### بودجهٔ token

- **همیشه‌لودشده در پروژهٔ مصرف‌کننده:** حدود ۲۶۰ token (بلوک + یک description).
- **مورد اصلی شما** (۱۰ خط تکراری در کامپوننت بزرگ): فقط بدنه، حدود ۱۰۰۰ token.
- **بدترین حالت** (همهٔ referenceها): حدود ۷.۵ هزار token.

## کار باز برای سازنده

- شکل دقیق قواعد سفارشی ESLint و AST کامپوننت محلی در `local-unit-size`.
- انتخاب plugin import (`import-x` یا `eslint-plugin-import`) برای `no-default-export`.
- متن نهایی referenceهای دست‌نویس از روی سند فارسی، به انگلیسی.

## خارج از scope این تغییر

- تکرار سه‌بارهٔ راهنمای enola در `AGENTS.md` و `.claude/rules/enola.md` این repo (حدود ۱۳۰۰ token در هر session). بلوک مدیریت‌شده با `enola install --hooks` نوشته می‌شود و دستی ویرایش نمی‌شود. این کار جدا پیگیری می‌شود.
- تصمیم‌های باز D-01، D-02 و D-04 تا D-15 در سند قواعد.
