# قواعد کدنویسی nexload — پیش‌نویس ۲.۳

> پیش‌نویس برای بازبینی. منبع: همهٔ skillهای `skills/` (۶۴۸ قاعدهٔ خام → ۴۱۹ پس از ادغام → 114 قاعدهٔ هسته در این سند) و سرشماری ساختار ۱۸ پروژه (۳۵۰۶ فایل TS).
> هر قاعده شناسه دارد (مثلاً `ST-03`). برای اصلاح، با شناسه ارجاع بده. قواعد حذف‌شده یا خاصِ یک پکیج در پیوست آمده‌اند.

## تغییرات پیش‌نویس ۲.۳

- **D-18 بسته شد:** واحد محلی وقتی به فایل `_` می‌رود که بیش از ۱۵ خط **و** پیچیدگی مستقل داشته باشد. سقف کل فایل حدود ۲۵۰ خط است. CD-08 به‌روز شد.
- **تصمیم‌های تازهٔ بسته (D-19 تا D-23):** شکل skill آموزش این قواعد به agentها. طراحی در `docs/superpowers/specs/2026-12-05-nexload-way-skill-design.md`.

## تغییرات پیش‌نویس ۲.۲

- **قاعدهٔ تازهٔ CD-08 (نردبان محل کد استخراج‌شده):** کد تکراری کوتاه به کامپوننت یا تابع محلی بالای تعریف اصلی می‌رود. کد بیش از ۱۵ خط با پیچیدگی مستقل به فایل `_` می‌رود. فقط نیاز واقعی ماژول دیگر آن را به `shared/` می‌برد. RE-07 و ST-14 به آن ارجاع می‌دهند.
- **تصمیم تازه:** D-18 (آیا فقط طول بیش از ۱۵ خط برای رفتن به فایل `_` کافی است).

## تغییرات پیش‌نویس ۲.۱

- **D-16 بسته شد:** نام نقش کامل نوشته می‌شود. فقط دو اختصار مجاز است: `comp` و `util`. قواعد ST-07 و مقدمهٔ جدول شرطی به‌روز شدند.
- **D-17 بسته شد:** ماژول موجودیت نام جمع دارد (`products`، `orders`). ماژول غیرموجودیتی نام مفهوم دارد (`auth`، `checkout`). ST-02 به‌روز شد.

## تغییرات پیش‌نویس ۲

- **هر فایل نقش دارد:** فایل بی‌نقش (`product-card.tsx`) دیگر مجاز نیست. نام پوشه بخشی از نام است و در نام فایل تکرار نمی‌شود: `modules/products/card.comp.tsx`. قواعد ST-02، ST-05 تا ST-07، ST-10، ST-11، NM-05، RE-07 و جدول شرطی بازنویسی شدند.
- **export default ممنوع است** مگر جایی که فریم‌ورک یا ابزار الزامش کند. NM-06 اجباری شد: نام symbol منبع حقیقت است و در import عوض نمی‌شود.
- **بخش تازهٔ `PM` (ts-pattern):** branch روی union فقط با `match().exhaustive()`. بخش کد TY-02، AS-04، ER-02 و RE-06 به PM منتقل شد.
- **نام ماژول در مثال‌ها جمع شد** (`modules/products`)، طبق مثال شما. تصمیم نهایی در D-17.
- **تصمیم‌های تازه:** D-16 (سیاست اختصار در نام نقش) و D-17 (جمع یا مفرد بودن نام ماژول). D-03 بسته شد.

## فهرست

- `TH` — ۱. فرایند فکر (10 قاعده)
- `ST` — ۲. ساختار فایل و پوشه (14 قاعده)
- `CD` — ۳. طراحی کد و انتزاع‌ها (8 قاعده)
- `NM` — ۴. نام‌گذاری (7 قاعده)
- `TY` — ۵. Type و مدل‌سازی داده (7 قاعده)
- `PM` — ۵ب. Branching با ts-pattern (8 قاعده)
- `ER` — ۶. خطاها و تاب‌آوری (6 قاعده)
- `AS` — ۷. state، async و چرخهٔ عمر (6 قاعده)
- `AP` — ۸. مرزهای API و اعتبارسنجی (6 قاعده)
- `SC` — ۹. امنیت (7 قاعده)
- `LG` — ۱۰. لاگ‌گیری (5 قاعده)
- `PK` — ۱۱. API package و انتشار (6 قاعده)
- `TS` — ۱۲. تست و تأیید صحت (7 قاعده)
- `RE` — ۱۳. React (7 قاعده)
- `UI` — ۱۴. طراحی و رابط کاربری (6 قاعده)
- `PL` — ۱۵. Payload CMS (9 قاعده)
- `FA` — ۱۶. فارسی و i18n (4 قاعده)
- تصمیم‌های باز
- پیوست: قواعد کنارگذاشته

## ۱. فرایند فکر

### TH-01 · کوچک‌ترین تغییر درست، فقط در محدودهٔ درخواست
**قاعده (اجباری):** کوچک‌ترین تغییر درست و قابل‌بازبینی را فقط در محدودهٔ درخواست بساز و رفتار بیرون از آن را دست نزن. صفحه، فیچر، abstraction یا side effect درخواست‌نشده اضافه نکن؛ اگر کار به dependency خارجی تازه، state machine یا جدول بیرون از محدوده، یا شکستن قرارداد عمومی نیاز دارد، متوقف شو و محدوده را دوباره تعیین کن.

```ts
// بد
// task: fix off-by-one in paginate()
const end = start + size;
export { paginate as getPage }; // unrequested rename
export function WishlistPage() { /* unrequested page */ }
// خوب
const end = start + size; // was: start + size + 1
```
منبع: `nexload/code/SKILL.md:10`, `nexload-reasoning/nexload-reasoning-discovery/references/scope-contract.md:61-68`

### TH-02 · پیش از ویرایش بخوان و رفتار فعلی را تثبیت کن
**قاعده (اجباری):** پیش از ویرایش، فایل کامل، callerهای واقعی، مسیر caller تا effect، تایپ‌ها و exportهای عمومی و تست‌های مرتبط را بخوان. در refactor اول رفتار فعلی را با یک تست متمرکز تثبیت کن و شکل خروجی، زمان‌بندی، ترتیب، mutation و خطا را بدون مجوز صریح تغییر نده.

```ts
// بد — refactor silently changes the contract
async function findUser(id: string) {
  const user = await repo.find(id);
  if (!user) throw new NotFoundError(id); // was: return null
  return user;
}
// خوب — characterize first, then refactor
it("returns null for an unknown id", async () => {
  expect(await findUser("missing")).toBeNull();
});
```
منبع: `nexload/code/references/behavior-and-correctness.md:5`, `nexload/code/SKILL.md:24`

### TH-03 · کد و runtime منبع حقیقت‌اند، نه حافظه یا مستندات
**قاعده (اجباری):** source، تست‌ها، exportها و declarationهای build‌شدهٔ فعلی را منبع حقیقت بدان؛ README، docs، skillها و حافظهٔ مدل هرگز بر رفتار runtime غلبه نمی‌کنند. نسخهٔ دقیق نصب‌شده را از lockfile بخوان، مستندات همان نسخه را مرجع بگیر و اگر نسخه معلوم نیست، عدم‌قطعیت را صریح اعلام کن.

```ts
// بد — semantics from memory
// "Next caches fetch by default"
const res = await fetch(url);
// خوب — semantics from the installed version
// next@15.x (pnpm-lock.yaml): fetch is not cached by default
const res = await fetch(url, { cache: "force-cache" });
```
منبع: `nexload/cto-review/references/scope-evidence-and-review-contract.md:59-66`, `healthcheck/core/SKILL.md:25`

### TH-04 · کد موجود شاهد است، نه سرمشق
**قاعده (اجباری):** کد موجود را شاهد رفتار فعلی بدان، نه الگوی طراحی یا اثبات درستی. نگذار باگ موجود رفتار مطلوب را تعریف کند؛ تعارض را ثبت کن، الگوی غلط را کپی نکن و task را به migration گسترش نده.

```ts
// بد — copied from legacy otp.ts "because it is the pattern"
try { await sendSms(to, text); } catch {}
// خوب
await sendSms(to, text); // let the recovering boundary handle it
// PR note: legacy otp.ts swallows errors; out of scope, not migrated
```
منبع: `nexload/cto-review/SKILL.md:25`, `nexload/react/SKILL.md:20`

### TH-05 · تغییر را در مالک واقعی و از seam موجود انجام بده
**قاعده (توصیه):** مالک واقعی state، type، policy، lifecycle و خطا را پیدا کن و تغییر را در همان ماژول و از طریق seam موجود یا native انجام بده. رفتار مالک را در مصرف‌کننده کپی یا دور نزن.

```ts
// بد — consumer duplicates the owner's type
type Order = { id: string; status: "paid" | "open" };
// خوب — derive from the canonical schema that owns it
type Order = z.infer<typeof orderSchema>;
```
منبع: `nexload/code/SKILL.md:29-30`

### TH-06 · پیچیدگی باید هزینه‌اش را بپردازد
**قاعده (اجباری):** abstraction، dependency، لایه، store، cache یا retry را فقط وقتی اضافه کن که پیچیدگی کل را کم کند یا یک نیاز سخت تأییدشده را برآورده کند. برای نیاز فعلی به‌علاوهٔ نزدیک‌ترین توسعهٔ معتبر (Now + 1) طراحی کن و مقیاس فرضی را رد کن.

```ts
// بد — one implementation, "for future providers"
interface SmsProvider { send(to: string, text: string): Promise<void> }
class SmsProviderFactory { create(kind: string): SmsProvider { /* ... */ } }
// خوب
export async function sendSms(to: string, text: string) { /* ... */ }
```
منبع: `nexload-reasoning/nexload-reasoning-design/SKILL.md:22-23`, `nexload/code/SKILL.md:50`

### TH-07 · ریشه را اصلاح کن، نه علامت را
**قاعده (اجباری):** اصلاح حدسی (`try/catch`، null check، `setTimeout`، optional chaining) نکن. اول خطا را با ارزان‌ترین repro قطعی بازتولید کن، فرضیه‌های رقیب را با یک آزمون تمایزدهنده رد کن و علت را در مرزی که قرارداد آن‌جا می‌شکند اصلاح کن.

```ts
// بد — hides the symptom
const total = order?.items?.reduce((s, i) => s + (i.price ?? 0), 0) ?? 0;
// خوب — repro, then reject bad input at the parsing boundary
it("rejects an item without price", () => {
  expect(() => parseOrder({ items: [{}] })).toThrow();
});
```
منبع: `nexload-reasoning/nexload-reasoning-investigation/references/systematic-debugging.md:7-11`, `nexload-reasoning/nexload-reasoning-investigation/SKILL.md:27-28`

### TH-08 · خودت بگرد و خودت تصمیم بگیر؛ policy را بپرس
**قاعده (اجباری):** پیش از پرسیدن، کد، config، git history و env را بررسی کن و جزئیات روتین (نام helper، جای فایل، تایپ محلی) را خودت تصمیم بگیر. فقط قانون کسب‌وکار پوشش‌داده‌نشده، تغییر شکنندهٔ قرارداد عمومی، migration مخرب یا policy محصول (rounding، grace period، visibility) را با یک پیش‌فرض پیشنهادی به مالک برگردان و هرگز بی‌صدا انتخابش نکن.

```ts
// بد — silent product policy
formatMoney(price, { displayUnit: "IRT", rounding: "round" });
// خوب — no policy yet: SDK keeps IRR when not divisible
formatMoney(price, { displayUnit: "IRT" });
// QUESTION(owner): round IRT display? proposed default: no rounding
```
منبع: `nexload-reasoning/nexload-reasoning-execution/SKILL.md:96-102`, `persian/SKILL.md:31`

### TH-09 · داده نساز و استنتاج را واقعیت جا نزن
**قاعده (اجباری):** هرگز داده یا اندازه‌گیری جعلی (قیمت، metric، testimonial، hash، confidence عددی) برای پر کردن جای خالی نساز. واقعیت، فرض و ناشناخته را جدا نگه دار، از وجود فایل، نام یا تکرار یک الگو نیت یا قابلیت را استنتاج نکن و ادعای «بررسی شد» را فقط با شاهد تازه بزن.

```ts
// بد
const plan = { price: 490_000, rating: 4.8, reviews: 1200 }; // invented
// خوب
const plan = { price: cmsPlan.price }; // approved source
// rating omitted: no data source yet [UNKNOWN]
```
منبع: `nexload/design-context/references/evidence-model.md:55`, `nexload-reasoning/nexload-reasoning/SKILL.md:15-16`

### TH-10 · سخت‌گیری را با برگشت‌پذیری تنظیم کن
**قاعده (اجباری):** فناوری درخواستی را فرضیه بدان و اول مسئلهٔ واقعی را قاب کن. تصمیم برگشت‌پذیر را سریع با ساده‌ترین قرارداد بگیر، تصمیم یک‌طرفه (API عمومی، migration مخرب، vendor lock) را با گزینه‌های جایگزین، pre-mortem و شرط بازگشت بگیر و وقتی عدم‌قطعیت باقی‌مانده عمل را تغییر نمی‌دهد، تحلیل را متوقف کن.

سناریو: درخواست «Redis اضافه کن» می‌رسد. مسئله را قاب کن: صفحهٔ محصول کند است. اگر `cache()` در React یا یک index دیتابیس کافی است (برگشت‌پذیر)، سریع همان را انجام بده. اگر راه‌حل به زیرساخت تازه یا قرارداد عمومی می‌رسد (یک‌طرفه)، دست‌کم یک گزینهٔ سادهٔ native را مقایسه کن، مهم‌ترین ریسک را نام ببر و شرط بازگشت را بنویس.

منبع: `nexload-reasoning/nexload-reasoning-evaluation/references/reversibility-ladder.md:7-43`, `nexload-reasoning/nexload-reasoning/SKILL.md:19-20`

## ۲. ساختار فایل و پوشه

### ST-01 · ریشهٔ src فقط پوشه‌های مجاز دارد
**قاعده (اجباری):** در ریشهٔ `src/` هر اپ فقط درخت میزبان (`app/` یا `routes/`)، `modules/`، `shared/` و پوشه‌های تولیدی (`generated/`، `migrations/`) بگذارید؛ فایل‌های قراردادی فریم‌ورک مثل `payload.config.ts` و `instrumentation.ts` استثنا هستند. `components/`، `lib/`، `jobs/` و `types/` سطح ریشه را به `modules/<feature>/` یا `shared/` ببرید و `seed/` و `scripts/` را بیرون از `src/` نگه دارید (پیشنهاد؛ تصمیم با شما).

```text
// بد
src/components/  src/lib/  src/jobs/  src/types/  src/seed/
// خوب
src/app/  src/modules/  src/shared/  src/generated/
src/payload.config.ts
scripts/seed.ts
```
منبع: census، `nexload/code/references/file-directory-structure.md:14-16`

### ST-02 · کد فیچر یک بار، در ماژول مستقل از استک
**قاعده (اجباری):** صفحه‌ها، کامپوننت‌ها و منطق دامنهٔ هر فیچر را یک بار در `src/modules/<feature>/` بنویسید و هرگز داخل درخت فریم‌ورک (Next `app/`، TanStack `routes/`، پیکربندی Payload) پیاده نکنید. نام پوشه `modules/` است، نه `features/` یا `domain/`. نام ماژول kebab-case است. ماژولی که حول یک موجودیت ساخته شده نام جمع دارد (`modules/products`، `modules/orders`). ماژولی که موجودیت نیست نام مفهوم دارد (`modules/auth`، `modules/checkout`، `modules/landing`) و جمع بسته نمی‌شود (D-17).

```text
// بد
app/(shop)/checkout/_components/price-row.tsx
app/(shop)/checkout/actions.ts
// خوب
modules/orders/checkout.page.tsx
modules/orders/_price-row.comp.tsx
modules/orders/pricing.service.ts
```
منبع: census، `nexload/code/references/file-directory-structure.md:83-89`

### ST-03 · درخت فریم‌ورک فقط mount می‌کند
**قاعده (اجباری):** در `app/`، `routes/` و `payload.config.ts` فقط فایل نازک re-export یا ثبت بنویسید که از `index.ts` ماژول می‌خواند. default export فقط در همین فایل‌های mount مجاز است، چون قرارداد فریم‌ورک است.

```ts
// بد: app/(shop)/checkout/page.tsx
export default async function Page() { /* ۲۰۰ خط منطق checkout */ }
// خوب: app/(shop)/checkout/page.tsx
export { CheckoutPage as default } from "@/modules/orders";
// خوب: routes/checkout.tsx
import { createFileRoute } from "@tanstack/react-router";
import { CheckoutPage } from "@/modules/orders";
export const Route = createFileRoute("/checkout")({ component: CheckoutPage });
```
منبع: census، `nexload/react/SKILL.md:48`

### ST-04 · index.ts تنها درِ عمومی است
**قاعده (اجباری):** ماژول یا پکیج دیگر فقط از راه `index.ts` به یک ماژول دسترسی دارد و `index.ts` فقط export و re-export دارد، هرگز پیاده‌سازی قابل‌توجه. درون خود ماژول هرگز از `index.ts` همان ماژول import نکنید و مستقیم از فایل مالک بخوانید (پکیج تک‌فایلی بسیار کوچک از بخش پیاده‌سازی معاف است؛ پیشنهاد؛ تصمیم با شما).

```ts
// بد: modules/carts/cart.page.tsx
import { calcTotal } from "@/modules/orders/pricing.service";
// خوب: modules/orders/index.ts
export { CheckoutPage } from "./checkout.page";
export { calcTotal } from "./pricing.service";
// خوب: modules/carts/cart.page.tsx
import { calcTotal } from "@/modules/orders";
```
منبع: `nexload/code/references/file-directory-structure.md:18-23`، census

### ST-05 · پیشوند `_` یعنی خصوصیِ ماژول
**قاعده (اجباری):** فایل خصوصی یک ماژول با `_` شروع می‌شود و باز هم نقش دارد (`_price-row.comp.tsx`، `_total.util.ts`). فایل `_` را هرگز از بیرون همان ماژول import یا از `index.ts` export نکنید. برای خصوصی‌سازی پوشهٔ `internal/` نسازید (پیشنهاد؛ تصمیم با شما).

```ts
// بد: modules/carts/drawer.comp.tsx
import { PriceRow } from "@/modules/orders/_price-row.comp";
// خوب: modules/orders/checkout.page.tsx
import { PriceRow } from "./_price-row.comp";
```
منبع: `nexload/react/references/component-contracts-and-locality.md:21-31`، census

### ST-06 · الگوی نام فایل: `<what>.<role>.<ext>`، پوشه بخشی از نام است
**قاعده (اجباری):** هر فایلی که پروژه می‌نویسد این شکل را دارد: `[_]<what>.<role>[.server|.client].<ext>`.
- `<what>` kebab-case است و نام پوشه را تکرار نمی‌کند، چون مسیر همان زمینه را می‌دهد: `modules/products/card.comp.tsx`، نه `modules/products/product-card.tsx`.
- اگر فایل خودِ موجودیت اصلی ماژول است، `<what>` نام همان موجودیت است: `modules/orders/order.collection.ts`.
- `<role>` از فهرست بستهٔ «جدول شرطی نام فایل» می‌آید. فایل بی‌نقش مجاز نیست.
- فقط این‌ها از الگو معاف‌اند: `index.ts`، نام‌های رزروشدهٔ فریم‌ورک (`page.tsx`، `layout.tsx`، `route.ts`، `payload.config.ts`)، فایل پیکربندی ابزار (`*.config.ts`، `package.json`)، فایل تولیدشده و migration.

فایل legacy را فقط وقتی rename کنید که همهٔ importها در همان تغییر به‌روز شوند. وگرنه مهاجرت را ثبت کنید.

```text
// بد
modules/products/ProductCard.tsx
modules/products/product-card.tsx        // نقش ندارد و نام پوشه را تکرار می‌کند
modules/products/utils.ts
// خوب
modules/products/card.comp.tsx           // export function ProductCard
modules/products/_price.util.ts
modules/products/catalog.service.server.ts
```
منبع: census، `nexload/code/references/file-directory-structure.md:9-12`، تصمیم شما (پیش‌نویس ۲)

### ST-07 · فهرست نقش‌ها بسته است و تکامل می‌یابد
**قاعده (اجباری):** نقش فایل فقط از «جدول شرطی نام فایل» انتخاب می‌شود. نقش تازه را فقط با افزودن به همان جدول (و manifest) بسازید، نه با اختراع در یک فایل. یک مفهوم یک نقش دارد: `.page` برای صفحه (نه `.view`) و `.test` برای تست (نه `.spec`). نام نقش کامل نوشته می‌شود. فقط دو اختصار مجاز است: `comp` (نه `component`) و `util` (نه `utils` یا `helper`). سرواژهٔ رایج صنعت (`dto` در نقش، `e2e` در نوع تست) اختصار حساب نمی‌شود. اختصار تازه فقط با تغییر همین قاعده و manifest اضافه می‌شود (D-16).

```text
// بد
login.view.tsx · card.component.tsx · card.spec.tsx · order.helpers.ts · status.const.ts · checkout.svc.ts
// خوب
login.page.tsx · card.comp.tsx · card.comp.test.tsx · _total.util.ts · status.constants.ts · checkout.service.ts
```
منبع: census، تصمیم شما (پیش‌نویس ۲ و D-16)

### ST-08 · مرز runtime بعد از نقش در نام فایل می‌آید
**قاعده (توصیه):** فایلی را که فقط روی سرور اجرا می‌شود (DB، secret) با `.server` و فایلی را که فقط در مرورگر اجرا می‌شود با `.client` بعد از نقش علامت بزنید: `catalog.service.server.ts`، `add-to-cart.comp.client.tsx`. `"use client"` را فقط روی کوچک‌ترین فایل برگ بگذارید که state، effect، event handler یا API مرورگر دارد، نه روی کل فیچر.

```ts
// بد: modules/products/card.comp.tsx
"use client"; // کل کارت برای یک onClick به مرورگر می‌رود
// خوب: modules/products/card.comp.tsx (server)
import { AddToCartButton } from "./_add-to-cart.comp.client";
// خوب: modules/products/catalog.service.server.ts
// فقط server component و route handler آن را import می‌کنند
```
منبع: census، `nexload/react/SKILL.md:51`

### ST-09 · ریشهٔ پکیج server-safe است
**قاعده (اجباری):** `src/index.ts` پکیج باید بدون React، CSS و API مرورگر import شود. کد client و Admin را در `src/admin/` یا `src/client/` بگذارید و فقط با subpath export جدا (`./admin`، `./client`) منتشر کنید.

```ts
// بد: src/index.ts
export { SlugFieldComponent } from "./admin/slug-field-component.js";
// خوب: src/index.ts (server-safe)
export { slugField } from "./slug-field.js";
// خوب: src/admin/index.ts → package.json "exports": { "./admin": "./dist/admin/index.js" }
export { SlugFieldComponent } from "./slug-field-component.js";
```
منبع: `nexload/code/references/file-directory-structure.md:117`، `payload-fields/core/SKILL.md:53`

### ST-10 · تست کنار کد، با نام کامل فایل آزموده
**قاعده (توصیه):** تست کنار فایلی که می‌آزماید می‌نشیند و نام کامل آن را با پسوند تست تکرار می‌کند: `pricing.service.test.ts` برای unit و `pricing.service.integration.test.ts` برای تست وابسته به DB یا سرویس واقعی. پوشهٔ `tests/`، `__tests__/` یا `types/` سطح بالا برای فایل‌های فیچر نسازید. تست e2e در `e2e/` ریشهٔ اپ با الگوی `<flow>.e2e.test.ts` و تست پکیجی که `dist/` را می‌آزماید در `test/` استثنا هستند (پیشنهاد؛ تصمیم با شما).

```text
// بد
__tests__/PricingService.spec.ts
tests/order-transitions.test.ts
// خوب
modules/orders/transitions.util.ts
modules/orders/transitions.util.test.ts
modules/orders/pricing.service.integration.test.ts
```
منبع: `nexload/code/references/file-directory-structure.md:14-16`، census

### ST-11 · helper متمرکز، نه کشوی درهم
**قاعده (توصیه):** هر helper فایل کوچک خودش را با نقش `.util` دارد و نامش کارش را می‌گوید (`slug.util.ts` با `formatSlug`). `utils.ts`، `helpers.ts` یا `common.ts` همه‌کاره نسازید. helper یک ماژول کنار همان ماژول با `_` می‌ماند و helper بین‌ماژولی در `shared/lib/` (در پکیج: `src/lib/`) می‌رود، نه `utils/` یا `helpers/` (پیشنهاد؛ تصمیم با شما).

```ts
// بد: src/utils.ts (۳۰۰ خط helper رشته، تاریخ و شبکه)
import { formatSlug } from "@/utils";
// خوب: shared/lib/slug.util.ts
export function formatSlug(input: string): string { /* ... */ }
// خوب: modules/orders/_price.util.ts (فقط برای orders)
```
منبع: `nexload/code/references/file-directory-structure.md:125`، `nexload/code/references/clean-code.md:15`

### ST-12 · Payload داخل ماژول دامنه
**قاعده (توصیه):** collection، global، hook، access، operations، job و endpoint هر دامنه را با پسوند نقش در `modules/<domain>/` بگذارید و `payload.config.ts` فقط آن‌ها را از `index.ts` ماژول ثبت کند. پوشهٔ سراسری `collections/` یا `endpoints/` نسازید (پیشنهاد؛ تصمیم با شما).

```ts
// بد: src/collections/orders/hooks/before-change.ts و endpoint درون buildConfig
export default buildConfig({ endpoints: [{ path: "/seo", method: "get", handler: async () => { /* ۸۰ خط */ } }] });
// خوب: modules/orders/{order.collection.ts, _total.before-change.ts, order.access.ts}
// payload.config.ts
import { Orders, orderEndpoints } from "@/modules/orders";
export default buildConfig({ collections: [Orders], endpoints: orderEndpoints /* ... */ });
```
منبع: `seo/SKILL.md:68`، census

### ST-13 · جهت وابستگی یک‌طرفه است
**قاعده (اجباری):** وابستگی فقط یک‌طرفه است: adapter به core، درخت فریم‌ورک به `modules/`، `modules/` به `shared/` و اپ به `packages/`؛ هرگز برعکس و هرگز import از یک اپ به اپ دیگر. چرخهٔ import را با بردن قطعهٔ مشترک به مالک واقعی‌اش حل کنید، نه با barrel تازه یا سطل `utils`.

```ts
// بد: apps/web/src/modules/orders/order.server.ts
import { Orders } from "../../../../cms/src/modules/orders";
// بد: shared/lib/price.ts
import type { CartItem } from "@/modules/carts";
// خوب: apps/web/src/modules/orders/order.server.ts
import type { Order } from "@acme/contracts";
```
منبع: `nexload/code/references/file-directory-structure.md:69`، `nexload/code/references/module-state-abstractions.md:20`

### ST-14 · لایه و فایل اضافه نسازید
**قاعده (اجباری):** کد ساده را به لایه، فایل، کلاس یا interface اضافه تقسیم نکنید؛ هر ماژول یک مسئولیت اصلی دارد و type و helper مرتبط کنار هم می‌مانند. هر کامپوننت مهم (با state، effect یا قرارداد مستقل) فایل خودش را دارد (CD-08) و پوشهٔ slice فقط برای کامپوننتی ساخته می‌شود که چند فایل خصوصی دارد.

```ts
// بد: برای یک تابع ۱۰ خطی
// lib/slug/slug-options.interface.ts · slug-formatter.class.ts · slug-formatter.factory.ts · index.ts
// خوب: shared/lib/slug.util.ts
export type SlugOptions = { maxLength?: number };
export function formatSlug(input: string, options: SlugOptions = {}): string { /* ... */ }
```
منبع: `nexload/code/SKILL.md:46`، `nexload/react/references/component-contracts-and-locality.md:12-19`

### جدول شرطی نام فایل

الگو: `[_]<what>.<role>[.server|.client].<ext>`. `<what>` نام پوشه را تکرار نمی‌کند. ستون «symbol» نام export را نشان می‌دهد (NM-05). نام نقش کامل است، جز دو اختصار `comp` و `util` (ST-07، D-16). فهرست نقش‌ها تکامل می‌یابد.

| نوع اپ | اگر فایل… | نقش | پوشه | مثال فایل | symbol |
| --- | --- | --- | --- | --- | --- |
| web | یک صفحهٔ کامل را رندر می‌کند | `.page.tsx` | `modules/<feature>/` | `checkout.page.tsx` | `CheckoutPage` |
| web | قاب مشترک چند صفحهٔ یک ماژول است | `.layout.tsx` | `modules/<feature>/` | `account.layout.tsx` | `AccountLayout` |
| web | حالت loading یک صفحه یا بخش است | `.skeleton.tsx` | کنار همان صفحه | `checkout.skeleton.tsx` | `CheckoutSkeleton` |
| web | صفحهٔ ماژول را در درخت فریم‌ورک mount می‌کند | نام رزروشدهٔ فریم‌ورک (بی‌نقش) | `app/` یا `routes/` | `app/(shop)/checkout/page.tsx` | default (الزام فریم‌ورک) |
| web | کامپوننت React است | `.comp.tsx` | `modules/<feature>/` یا `shared/ui/` | `modules/products/card.comp.tsx` | `ProductCard` |
| web | کامپوننت فقط برای همین ماژول است | `_<what>.comp.tsx` | `modules/<feature>/` | `_price-row.comp.tsx` | `PriceRow` |
| web | React hook است | `.hook.ts` | `modules/<feature>/` | `modules/carts/state.hook.ts` | `useCartState` |
| web | React context provider است | `.provider.tsx` | `modules/<feature>/` | `modules/carts/cart.provider.tsx` | `CartProvider` |
| web، cms | فقط روی سرور اجرا می‌شود | `<role>.server.ts` | کنار مالک | `catalog.service.server.ts` | `loadCatalog` |
| web | فقط در مرورگر اجرا می‌شود و `"use client"` دارد | `<role>.client.tsx` | کنار مصرف‌کننده | `_add-to-cart.comp.client.tsx` | `AddToCartButton` |
| همه | تابع خالص کمکی است | `.util.ts` | کنار ماژول با `_`، یا `shared/lib/` | `shared/lib/slug.util.ts` | `formatSlug` |
| همه | schema اعتبارسنجی Zod است | `.schema.ts` | `modules/<feature>/` | `modules/orders/checkout.schema.ts` | `checkoutSchema` |
| api، cms | به سرویس بیرونی (درگاه، SMS) وصل می‌شود | `.adapter.ts` | `modules/<domain>/` | `modules/payments/zibal.adapter.ts` | `createZibalAdapter` |
| api، cms | منطق دامنه یا use case را اجرا می‌کند | `.service.ts` | `modules/<domain>/` | `modules/orders/pricing.service.ts` | `calcOrderTotal` |
| api | روت‌های RPC یا HTTP را ثبت می‌کند | `.router.ts` | `modules/<domain>/` | `modules/payments/payment.router.ts` | `paymentRouter` |
| api | داده را بین لایه‌ها تبدیل می‌کند | `.mapper.ts` | `modules/<domain>/` | `modules/products/product.mapper.ts` | `toProductDto` |
| api | ورودی یا خروجی یک endpoint را توصیف می‌کند | `.dto.ts` | `modules/<domain>/` | `modules/customers/create.dto.ts` | `CreateCustomerDto` |
| package | قرارداد API بین اپ‌ها است | `.contract.ts` | `packages/contracts/src/` | `catalog.contract.ts` | `catalogContract` |
| package | مدل canonical یک موجودیت است | `.entity.ts` | `packages/schema/src/<domain>/` | `payments/payment.entity.ts` | `paymentEntity` |
| cms | collection در Payload است | `.collection.ts` | `modules/<domain>/` | `modules/orders/order.collection.ts` | `Orders` |
| cms | global در Payload است | `.global.ts` | `modules/<domain>/` | `modules/settings/store.global.ts` | `StoreSettings` |
| cms | hook یک collection است | `_<what>.<hook-type>.ts` (`before-validate`، `before-change`، `after-change`، `after-read`، `after-delete`) | کنار collection | `_total.before-change.ts` | `computeOrderTotal` |
| cms | قانون دسترسی Payload است | `.access.ts` | `modules/<domain>/` | `modules/customers/customer.access.ts` | `customerAccess` |
| cms | عملیات تایپ‌دار روی Local API است | `.operations.ts` | `modules/<domain>/` | `modules/payments/payment.operations.ts` | `paymentOperations` |
| api، cms | job یا task پس‌زمینه است | `.job.ts` | `modules/<domain>/` | `modules/orders/expiry.job.ts` | `orderExpiryJob` |
| api، cms | custom endpoint است | `.endpoint.ts` | `modules/<domain>/` | `modules/catalog/preview.endpoint.ts` | `catalogPreviewEndpoint` |
| همه | فقط type است | `.types.ts` | کنار مالک | `modules/products/card.types.ts` | `ProductCardProps` |
| همه | ثابت‌های ماژول است | `.constants.ts` | `modules/<feature>/` | `modules/shop/shop.constants.ts` | `shopPageSize` |
| همه | کلاس‌ها یا کدهای خطای ماژول است | `.errors.ts` | `modules/<domain>/` | `modules/payments/payment.errors.ts` | `PaymentDeclinedError` |
| همه | تست unit است | `<file>.test.ts(x)` | کنار فایل آزموده | `pricing.service.test.ts` | — |
| همه | به DB یا سرویس واقعی وابسته است | `<file>.integration.test.ts` | کنار فایل آزموده | `pricing.service.integration.test.ts` | — |
| web | جریان کامل کاربر را در مرورگر می‌آزماید | `<flow>.e2e.test.ts` | `e2e/` در ریشهٔ اپ | `checkout.e2e.test.ts` | — |
| همه | درِ عمومی ماژول است | `index.ts` (بی‌نقش) | ریشهٔ ماژول | `modules/orders/index.ts` | فقط re-export |
| همه | پیکربندی ابزار یا فریم‌ورک است | نام الزامی ابزار (بی‌نقش) | ریشهٔ اپ یا پکیج | `vitest.config.ts` | default (الزام ابزار) |
| package | کد client یا Admin پکیج است | نقش‌های بالا + `index.ts` | `src/admin/` یا `src/client/` | `src/admin/slug-cell.comp.tsx` | `SlugCell` |

## ۳. طراحی کد و انتزاع‌ها

### CD-01 · هر انتزاع باید همین حالا هزینه‌اش را بدهد (Now+1)
**قاعده (اجباری):** هر فایل، لایه، wrapper، factory، registry، interface، store، cache یا وابستگی را فقط برای نیاز تأییدشده‌ی امروز به‌علاوه‌ی حداکثر نزدیک‌ترین توسعه‌ی محتمل (Now+1) اضافه کن. پیش از نگه‌داشتن هر انتزاع مهم بپرس امروز بدون آن چه قابلیتی از دست می‌رود و آیا API بومی یا یک helper متمرکز همان را ارزان‌تر می‌دهد. سادگی هرگز بهانه‌ی حذف مرز، validation، invariant یا cleanup لازم نیست.

```ts
// بد
interface ISmsProvider { send(to: string, text: string): Promise<void> }
class SmsProviderFactory { private registry = new Map<string, ISmsProvider>() } // one provider exists
const id = new IdGeneratorAdapter(new UuidV4Strategy()).next();
export const createOrder = (body: unknown) => db.insert(body as Order); // "simple": no validation
// خوب
export async function sendSms(to: string, text: string): Promise<void> {
  await kavenegar.send({ receptor: to, message: text });
}
const id = crypto.randomUUID();
```
منبع: `nexload/code/SKILL.md:33`، `nexload/cto-review/references/architecture-and-decision-lenses.md:64-80`

### CD-02 · جهت وابستگی یک‌طرفه؛ policy جدا از transport
**قاعده (اجباری):** وابستگی را یک‌طرفه نگه دار: integration/framework → runtime adapter → core مستقل از runtime؛ core و business policy هرگز adapter، framework یا جزئیات transport، UI و persistence را import نمی‌کنند و handlerها فقط درخواست را به عملیات core ترجمه می‌کنند. import graph را acyclic نگه دار و cycle را در مرز مسئولیت حل کن، نه با barrel یا پوشه‌ی utils تازه.

```ts
// بد
// core/order.ts
import { getPayload } from 'payload';
// pricing/discount.ts
import { toCents } from '../http/handlers.js';
// خوب
// core/order.ts
export interface OrderStore { save(order: Order): Promise<void> }
export const canRefund = (order: Order) => order.status === 'paid' && !order.refundedAt;
// app/api/refund/route.ts: Request -> loadOrder -> canRefund(order) -> Response
```
منبع: `nexload/package/references/ownership-and-runtime-boundaries.md:14-22`، `nexload/code/references/module-state-abstractions.md:20`

### CD-03 · یک منبع حقیقت برای هر دانسته
**قاعده (اجباری):** هر قاعده‌ی کسب‌وکار، مقدار config، schema، مجموعه‌ی identifier و type را فقط در یک منبع canonical تعریف کن و لایه‌های دیگر (form، API، CMS، cache tag، type) را از آن derive کن. دو مالک برای یک state یا کپی دستی از type تولیدشده ممنوع است.

```ts
// بد
// form: price > 0; API: price >= 100; Payload field: min: 1
interface ProductRow { title: string } // hand copy of generated Payload type
revalidateTag(`product-${id}`); // CMS emits product:${locale}:${id}
// خوب
export const minPrice = 100; // imported by form schema, API and Payload field
import type { Product } from '@/payload-types';
export const productTag = (locale: string, id: string) => `product:${locale}:${id}`;
```
منبع: `nexload-reasoning/nexload-reasoning-design/references/state-ownership.md:9`، `nexload/cto-review/references/architecture-and-decision-lenses.md:109-117`

### CD-04 · وابستگی و config صریح، بدون global تغییرپذیر
**قاعده (اجباری):** وابستگی‌ها و configuration را صریحاً از پارامتر یا factory function پاس بده و هرگز config را در متغیر global تغییرپذیر ماژول یا singleton راحتی پنهان نکن؛ config ورودی caller را هم بی‌صدا mutate نکن. singleton سراسری فقط وقتی مجاز است که هویت process خودِ قرارداد باشد.

```ts
// بد
let config: ClientConfig = {};
export function configure(next: ClientConfig) { config = next; }
import { stripe } from '../global-stripe';
// خوب
export function createClient(options: { baseUrl: string; timeoutMs: number }) { /* ... */ }
export function createCheckout(deps: { gateway: PaymentGateway }) { /* ... */ }
```
منبع: `nexload/code/references/behavior-and-correctness.md:25`، `nexload/package/SKILL.md:50`

### CD-05 · اول reuse؛ تغییر رفتار فقط از seam عمومی
**قاعده (اجباری):** پیش از نوشتن کد، interface موازی یا افزودن پکیج، به‌ترتیب API بومی platform، seam موجودِ ماژول مالک، قابلیت framework (مثل Payload Versions و generated types) و helperهای SDK را ترجیح بده؛ برای کار بدیهی پکیج اضافه نکن، ولی برای crypto، protocol و امنیت از کتابخانه‌ی نگه‌داری‌شده استفاده کن. رفتار هر پکیج یا framework را فقط از extension seam عمومی (plugin، provider، overrides) تغییر بده و هرگز internals را patch نکن.

```ts
// بد
import { v4 } from 'uuid';
import isEmpty from 'lodash.isempty';
(cms.payload as any).fetch = myFetch;
// خوب
const id = crypto.randomUUID();
const label = formatNumber(total); // @nexload-sdk/persian/digits
plugins: [defineClientPlugin({ name: 'auth', wrapTransport })]
```
منبع: `nexload/code/SKILL.md:30`، `payload-operations/client/SKILL.md:74`

### CD-06 · ماژول عمیق با یک مسئولیت؛ استخراج برای فهم، نه شمارش
**قاعده (اجباری):** هر ماژول یک مسئولیت اصلی دارد و ساخت، تغییر، همزمانی و cleanup state آن آشکار است؛ interface بیرونی کوچک بماند و پیچیدگی را پنهان کند، و کد ساده را به فایل‌ها، لایه‌ها یا wrapperهای سطحی خرد نکن. تابع یا ماژول را فقط برای فهم، مالکیت یا reuse واقعی استخراج کن و تکرار را فقط وقتی یکی کن که دلیل تغییر مشترک دارند.

```ts
// بد
// rate-limiter/{interface.ts,impl.ts,factory.ts,constants.ts} for 30 lines
export { buildTag, signBody, retryPost, drainQueue } from './internal.js';
const is429 = (status: number) => status === 429;
const is5xx = (status: number) => status >= 500;
// خوب
// rate-limiter.ts: owns bucket map, its mutation and dispose()
export function createRevalidator(options: RevalidatorOptions): Revalidator {
  /* batching, signing, retries hidden inside */
}
const canRetryResponse = (r: Response) => r.status === 429 || r.status >= 500;
```
منبع: `nexload/code/SKILL.md:46`، `nexload/code/references/clean-code.md:15`

### CD-07 · کد legacy شاهد رفتار است، نه الگوی طراحی
**قاعده (اجباری):** کد و تست فعلی را مدرک رفتار بدان، نه سابقه‌ی طراحی. اگر الگوی legacy با قواعد nexload تعارض دارد، در کد جدید از قواعد پیروی کن و تعارض را گزارش کن؛ الگو را تکثیر نکن و آن را بی‌صدا در کل repo هم اصلاح نکن.

سناریو: ماژول جدید کنار `client.ts` قدیمی ساخته می‌شود که `configure()` global دارد. ماژول جدید config را از `createClient(options)` می‌گیرد و در handoff می‌نویسی: «`client.ts` هنوز global دارد؛ migration خارج از scope ماند». کپی کردن `configure()` «برای یکدستی» یا بازنویسی همه‌ی فایل‌های قدیمی در همین تغییر هر دو خطاست.

منبع: `nexload/code/SKILL.md:16`، `nexload/code/references/module-state-abstractions.md:14`

### CD-08 · نردبان محل کد استخراج‌شده: درون‌خطی، محلی، فایل `_`، `shared/`
**قاعده (اجباری):** کدی که از یک تابع یا کامپوننت بیرون کشیده می‌شود، روی اولین پلهٔ این نردبان که کافی است می‌نشیند. پله فقط وقتی بالا می‌رود که شرط پلهٔ بعد برقرار شود.

| پله | کِی | کجا | export |
|---|---|---|---|
| ۰. درون‌خطی | یک بار استفاده شده و نام دادن به آن فهم را بهتر نمی‌کند | داخل همان تابع یا JSX | — |
| ۱. محلی | در همان فایل تکرار شده (دست‌کم دو بار) یا نام دادن به آن فهم را بهتر می‌کند؛ حداکثر حدود ۱۵ خط و بدون پیچیدگی مستقل | همان فایل، بالای تعریف کامپوننت یا تابع اصلی | ندارد |
| ۲. فایل خصوصی | بیش از ۱۵ خط و پیچیدگی مستقل دارد، یا فایل دیگری از همین ماژول به آن نیاز دارد، یا فایل اصلی از حدود ۲۵۰ خط گذشته است (اول بزرگ‌ترین واحد محلی) | `_<what>.<role>` در همان ماژول (ST-05) | named، فقط داخل ماژول |
| ۳. مشترک | ماژول دیگری واقعاً به آن نیاز دارد | `shared/ui/` یا `shared/lib/` (ST-11) | named، از `index.ts` |

- **پیچیدگی مستقل** یعنی دست‌کم یکی از این‌ها: state، effect یا hook خودش؛ branch روی union (`match`)؛ props با قرارداد مستقل؛ یا رفتاری که تست جدا لازم دارد.
- واحد محلی export نمی‌شود، پس نام کوتاه دارد (`Row`، `toLine`) و قاعدهٔ NM-05 بر آن اعمال نمی‌شود. وقتی به پلهٔ ۲ یا ۳ می‌رود نام context‌دار می‌گیرد (`OrderSummaryRow`).
- واحد محلی همهٔ داده را از props یا آرگومان می‌گیرد و به state یا متغیر کامپوننت والد closure ندارد. برای همین جابه‌جایی‌اش به پلهٔ بعد فقط انتقال فایل است.
- ترکیب UI: واحد محلی فقط چیدمان درونی خودش را دارد. فاصله و هم‌ترازی بین واحدها مال والد است (UI-02). به‌جای flag بولی برای حالت‌های مختلف، `children` یا یک prop معنادار بگیرد.
- همین نردبان برای تابع کمکی غیر UI هم برقرار است: تابع محلی بالای تابع اصلی، بعد `_<what>.util.ts`، بعد `shared/lib/<what>.util.ts`.
- پلهٔ ۳ پیش‌بینی نمی‌شود. تا ماژول دوم واقعاً به کد نیاز نداشته باشد، کد را به `shared/` نبرید (CD-01).

```tsx
// بد: modules/orders/summary.comp.tsx — همان ۵ خط سه بار کپی شده
export function OrderSummary({ order }: OrderSummaryProps) {
  return (
    <dl className="grid gap-2">
      <div className="flex justify-between"><dt>جمع کالاها</dt><dd>{formatPrice(order.subtotal)}</dd></div>
      <div className="flex justify-between"><dt>ارسال</dt><dd>{formatPrice(order.shipping)}</dd></div>
      <div className="flex justify-between"><dt>مبلغ نهایی</dt><dd>{formatPrice(order.total)}</dd></div>
    </dl>
  );
}

// خوب (پلهٔ ۱): کامپوننت محلی بالای کامپوننت اصلی، بدون export
type RowProps = { label: string; amount: number };
function Row({ label, amount }: RowProps) {
  return (
    <div className="flex justify-between">
      <dt>{label}</dt>
      <dd>{formatPrice(amount)}</dd>
    </div>
  );
}

export function OrderSummary({ order }: OrderSummaryProps) {
  return (
    <dl className="grid gap-2">
      <Row label="جمع کالاها" amount={order.subtotal} />
      <Row label="ارسال" amount={order.shipping} />
      <Row label="مبلغ نهایی" amount={order.total} />
    </dl>
  );
}
```

```text
// پلهٔ ۲: Row بزرگ شد (tooltip تخفیف، حالت loading، branch روی نوع مبلغ)
modules/orders/summary.comp.tsx          // import { OrderSummaryRow } from "./_summary-row.comp";
modules/orders/_summary-row.comp.tsx     // export function OrderSummaryRow
modules/orders/_summary-row.comp.test.tsx
```
منبع: تصمیم شما (پیش‌نویس ۲.۲)، `nexload/react/references/component-contracts-and-locality.md:12-31`، CD-06

## ۴. نام‌گذاری

### NM-01 · نام‌های دامنه‌محور با casing یکدست
**قاعده (توصیه):** از واژه‌های دامنه که نیت را نشان می‌دهند استفاده کن. متغیر، پارامتر و تابع را camelCase و type، interface و شناسهٔ کامپوننت React را PascalCase نام بگذار.

```ts
// بد
const arr2 = data.filter(f);
interface invoice_summary { total: number }
// خوب
const overdueInvoices = invoices.filter(isOverdue);
interface InvoiceSummary { total: number }
export function ProductCard() {}
```
منبع: `nexload/code/references/clean-code.md:7`، `nexload/react/SKILL.md:50`

### NM-02 · نام صادق، بدون اختصار محلی و پیشوند تکراری
**قاعده (توصیه):** فقط از اختصارهای رایج (`api`، `sms`، `otp`، `seo`، `sku`، `url`) استفاده کن و اختصار محلی پروژه نساز. نامی که بیش از تضمین واقعی مقدار ادعا می‌کند یا پیشوند تکراریِ context دارد ننویس.

```ts
// بد
const ordTot = sumLines(order.lines);
const validUser = JSON.parse(raw); // هرگز validate نشده
// خوب
const orderTotal = sumLines(order.lines);
const parsedUser: unknown = JSON.parse(raw);
```
منبع: `nexload/code/references/clean-code.md:7`، `payload/collection-design/references/industry-naming-patterns.md:145-171`

### NM-03 · فعل دقیق برای تابع، گزاره برای boolean
**قاعده (توصیه):** تابع را با فعل دقیق (`parse`، `resolve`، `load`، `save`) و boolean را به شکل گزاره (`is`، `has`، `can`، `should`) نام بگذار. پسوند `Async` را فقط وقتی بگذار که نسخهٔ sync واقعی وجود دارد یا API موجود همین قرارداد را دارد.

```ts
// بد
async function order(id: string): Promise<Order> {}
const ready = status === 'ok';
fetchUserAsync(); // نسخهٔ sync ندارد
// خوب
async function loadOrder(id: string): Promise<Order> {}
const isReady = status === 'ok';
readConfig(); readConfigAsync(); // هر دو نسخه وجود دارند
```
منبع: `nexload/code/references/clean-code.md:7`، `payload/collection-design/references/field-naming-standard.md:46-66`

### NM-04 · واحد و نوع زمان در نام
**قاعده (توصیه):** نام ثابت یا عدد باید سیاست یا واحدش را بگوید (`Ms`، `Count`، `Amount`)؛ `const` به‌تنهایی UPPER_SNAKE_CASE لازم ندارد. لحظهٔ زمانی را با پسوند `At` و تاریخ تقویمی را با پسوند `Date` (بدون `At`) نام بگذار.

```ts
// بد
const TIMEOUT = 5000; // ثانیه یا میلی‌ثانیه؟
interface Invoice { paymentTime: string; invoiceDateAt: string }
// خوب
const requestTimeoutMs = 5000;
interface Invoice { paidAt: string; invoiceDate: string } // instant / YYYY-MM-DD
```
منبع: `nexload/code/references/clean-code.md:7`، `payload/collection-design/references/field-naming-standard.md:68-95`

### NM-05 · نام symbol صادرشده بدون مسیرش هم معنا دارد
**قاعده (اجباری):** چون نام فایل زمینهٔ پوشه را حذف می‌کند و import تغییر نام نمی‌دهد (NM-06)، نام symbol صادرشده باید زمینه را با خود داشته باشد و در کل app یکتا باشد. کامپوننت و type با PascalCase، تابع، hook و مقدار با camelCase نام می‌گیرند. نام فایل‌ها kebab-case است (ST-06).

```ts
// بد: modules/products/card.comp.tsx
export function Card() {}            // با Card ماژول orders تداخل دارد
// خوب: modules/products/card.comp.tsx
export function ProductCard() {}
// خوب: modules/carts/state.hook.ts
export function useCartState() {}
```
منبع: تصمیم شما (پیش‌نویس ۲)، `nexload/react/SKILL.md:50`

### NM-06 · export default ممنوع؛ نام symbol منبع حقیقت است
**قاعده (اجباری):** همه چیز را با named export منتشر کنید. export default فقط جایی مجاز است که فریم‌ورک یا ابزار آن را الزام کند: فایل mount در `app/` و `routes/`، `payload.config.ts`، `*.config.ts`. در این فایل‌ها هم symbol را از ماژول re-export کنید، نه اینکه تعریفش کنید. هنگام import نام را با `as` عوض نکنید. استثنا فقط تداخل نام دو پکیج بیرونی است. حذف default از API عمومی منتشرشده breaking change است.

```ts
// بد: modules/products/card.comp.tsx
export default function Card({ product }: Props) {}
// جای دیگر:
import ProductTile from "@/modules/products/card.comp";   // نام دلخواه، جست‌وجوناپذیر
import { ProductCard as Tile } from "@/modules/products"; // تغییر نام بی‌دلیل
// خوب
export function ProductCard({ product }: ProductCardProps) {}
import { ProductCard } from "@/modules/products";
// app/(shop)/products/[slug]/page.tsx — الزام فریم‌ورک
export { ProductPage as default } from "@/modules/products";
```
اجرا: `import/no-default-export` با override برای مسیرهای فریم‌ورک و فایل‌های config.

منبع: تصمیم شما (پیش‌نویس ۲)، `nexload/react/SKILL.md:37`، census

### NM-07 · شناسه‌های ماشین‌خوان پایدار و معنایی
**قاعده (اجباری):** نامی که ماشین روی آن filter یا branch می‌کند (log event، error code، نام check و metric، slug، artifact ID) باید پایدار، یکتا و معنایی باشد و هرگز ID، tenant، عنوان یا timestamp را در خود نگیرد؛ مقدار پویا در field می‌رود. log event را `domain.entity.action` با حروف کوچک و فعل گذشته، و error code را UPPER_SNAKE_CASE با پیام عمومی بنویس.

```ts
// بد
logger.info({ event: `payment ${paymentId} verify` }, 'ok');
defineHealthCheck({ name: `postgres-${tenantId}` /* ... */ });
errors: { emailTaken: { status: 409, message: err.message } }
// خوب
logger.info({ event: 'payment.attempt.verified', paymentId }, 'Payment verified');
defineHealthCheck({ name: 'postgres-primary' /* ... */ });
errors: { EMAIL_TAKEN: { status: 409, message: 'Email is already registered.' } }
```
منبع: `logger/references/level-and-event-rules.md:19`، `healthcheck/custom-checks/references/check-vs-collector.md:30`

## ۵. Type و مدل‌سازی داده

### TY-01 · مرز اعتماد: `unknown` بگیر، یک‌بار parse کن
**قاعده (اجباری):** مقداری را که از منبع نامطمئن می‌آید (HTTP، JSON، env، storage، خروجی process، callback شخص ثالث) به‌صورت `unknown` بگیر و فقط یک‌بار در مرز با schema اعتبارسنجی کن، سپس همان type را بدون assertion دوباره به پایین بفرست. `as T`، `as const` و `typeof v === 'function'` اعتبارسنجی runtime نیستند؛ اگر پروتکل plain object می‌خواهد، array، `null` و prototype غیرمنتظره را رد کن.

```ts
// بد
const body = await res.json(); // any
renderOrder(body as Order);
// خوب
const body: unknown = await res.json();
const order = orderSchema.parse(body); // Order from here on
renderOrder(order);
```
منبع: `nexload/code/references/type-trust-boundaries.md:9-16`، `nexload/code/references/type-trust-boundaries.md:39`

### TY-02 · کمبود مدل‌سازی را با `any`، `!` و `as` پنهان نکن
**قاعده (اجباری):** union ناقص، nullability یا validation جاافتاده را با `any`، non-null `!` یا assertion نپوشان؛ union را کامل مدل کن، روی آن فقط با `match().exhaustive()` branch کن (PM-01) و indexed access را احتمالاً `undefined` بدان (`noUncheckedIndexedAccess`). assertion یا `any` فقط وقتی مجاز است که compiler نتواند invariant اثبات‌شده را بیان کند؛ آن را با توضیح محلی در یک adapter مرزی نگه دار و هرگز به public API یا declaration منتشرشده نکشان.

```ts
// بد
return items[0]!.id;
export function track(data: any): any {}
// خوب
const first = items[0];
if (!first) return null;
return first.id;
```
منبع: `nexload/code/SKILL.md:44`، `nexload/code/references/type-trust-boundaries.md:28-37`

### TY-03 · type را از منبع canonical مشتق کن، دستی کپی نکن
**قاعده (توصیه):** type را از schema، const array، factory یا typeهای تولیدشده‌ی framework مشتق کن و DTO، union یا شکل خطا را دستی تکرار نکن؛ برای سندهای Payload، typeهای تولیدشده اجباری است. جایی که ورودی و خروجی schema فرق دارند `z.input` و `z.output` را جدا نگه دار، و برای API عمومی و مشترک type صریح بنویس؛ inference فقط برای مقدارهای محلی بدیهی است.

```ts
// بد
type Status = 'ok' | 'degraded' | 'down'; // copy of STATUSES
interface OrderRow { id: string; customer: string } // copy of payload-types
// خوب
const STATUSES = ['ok', 'degraded', 'down'] as const;
type Status = (typeof STATUSES)[number];
type OrderInput = z.input<typeof orderSchema>;
export function createProbe(opts: ProbeOptions): Probe { /* ... */ }
```
منبع: `nexload/code/references/type-trust-boundaries.md:20-22`، `payload-schema/use/SKILL.md:23`

### TY-04 · حالت ناممکن را غیرقابل‌نمایش کن
**قاعده (توصیه):** حالت‌ها، optionها و نتیجه‌های متقابلاً انحصاری را با discriminated union (`status`، `kind`، `ok`) مدل کن، نه با booleanها یا فیلدهای optional مستقل؛ config‌ای را که هر دو گزینه یا هیچ‌کدام را دارد در runtime رد کن. flagهای واقعاً مستقل (مثل `isOpen` و `isDisabled`) به union نیاز ندارند. branch روی این union طبق PM-01 انجام می‌شود.

```ts
// بد
const [isLoading, setIsLoading] = useState(false);
const [error, setError] = useState<string>();
// خوب
type OrderState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'success'; order: Order };
```
منبع: `nexload/react/references/state-effects-and-runtime-boundaries.md:18`، `payload-revalidate/references/api-contract.md:134-137`

### TY-05 · مقدار نامعلوم `null` است، نه صفر یا رشته‌ی خالی
**قاعده (اجباری):** مقدار نامعلوم یا نامحدود را `null` بگذار، هرگز `''`، `0` یا پیش‌فرض باورپذیر؛ لیست خالی یعنی «بررسی شد و نبود»، نه «بررسی نشد». در update، `null` صریح پاک می‌کند و کلید غایب مقدار قبلی را نگه می‌دارد؛ `required` (حضور فیلد) را از `nullable` (مقدار می‌تواند `null` باشد) جدا نگه دار.

```ts
// بد
const deliveryFeeMinor = 0; // probably free
onClear={() => setValue('')}
// خوب
const deliveryFeeMinor: number | null = null; // not known yet
onClear={() => setValue(null)}
```
منبع: `nexload/design-context/references/pipeline.md:75-77`، `payload-schema/use/SKILL.md:52-53`

### TY-06 · مقدار canonical خام ذخیره کن، فرمت را فقط در مرز بساز
**قاعده (اجباری):** پول را عدد صحیح safe در minor unit با ارز یا واحد صریح روی هر مقدار نگه دار؛ float ذخیره نکن، تبدیل واحد را دستی نکن و بدون سیاست rounding صریح از طرف product گرد نکن. شناسه‌ها (موبایل، کد ملی، کد پستی، شبا) را رشته‌ی رقمی ASCII با صفرهای ابتدایی نگه دار، و فرمت‌هایی مثل E.164 یا متن واحددار (`'42 ms'`) را فقط در مرزی که لازمشان دارد تولید کن.

```ts
// بد
const price = 12.5;
const nationalCode = 12345678; // leading zeros lost
// خوب
const price = money(1250005, 'IRR');
const nationalCode = '0012345678';
await sms.send(toE164Mobile(user.mobile), text);
```
منبع: `payload-fields/money/SKILL.md:47-49`، `persian/SKILL.md:30`

### TY-07 · زمان: instant با timezone صریح، تقویم فقط برای نمایش
**قاعده (اجباری):** ورودی date-time را فقط با timezone صریح بپذیر، instantها را مقایسه کن و به‌صورت UTC ISO ذخیره کن؛ Jalali فقط برای ورودی و نمایش است و هرگز ذخیره نمی‌شود. instant را با پسوند `At` نام‌گذاری کن و تاریخ تقویمی را با اسم دامنه (`birthDate`، `invoiceDate`).

```ts
// بد
const startsAt = '2026-12-04 09:30'; // zone unknown
setValue('1403/02/15');
// خوب
const startsAt = startsAtSchema.parse('2026-12-04T09:30:00+03:30');
setValue(date.toISOString());
```
منبع: `payload-schema/develop/references/factory-error-contract.md:5`، `payload-fields/jalali-date/references/persistence-and-timezone.md:5`

## ۵ب. Branching با ts-pattern

> `ts-pattern` (نسخهٔ 5.9.2) در nexload-e-commerce در همهٔ workspaceها نصب است و ESLint در آن‌جا `SwitchStatement` را ممنوع کرده است. این بخش همان قرارداد را برای همهٔ پروژه‌ها عمومی می‌کند.

### PM-01 · branch روی union فقط با `match().exhaustive()`
**قاعده (اجباری):** هر branch روی مقدار بسته (discriminated union، union رشته‌ای، status سفارش و پرداخت، `blockType` در Payload، `kind`، `ok` در result) با `match(value).with(...).exhaustive()` نوشته می‌شود. `switch` ممنوع است (ESLint: `no-restricted-syntax` روی `SwitchStatement`). زنجیرهٔ `if/else` روی یک مقدار و ternary تودرتو هم ممنوع است. وقتی عضو تازه‌ای به union اضافه شود، compiler همهٔ جاهای branch را نشان می‌دهد.

```ts
// بد
switch (payment.status) {
  case "paid": return "پرداخت شد";
  case "failed": return "ناموفق";
} // "refunded" later added -> silently undefined
// خوب
import { match } from "ts-pattern";
const label = match(payment.status)
  .with("paid", () => "پرداخت شد")
  .with("failed", () => "ناموفق")
  .with("refunded", () => "بازگشت داده شد")
  .exhaustive();
```
منبع: nexload-e-commerce `docs/architecture/CODING-STANDARDS.md:7-16`؛ جایگزین بخش `assertNever` در TY-02

### PM-02 · `.exhaustive()` پیش‌فرض؛ `.otherwise()` فقط برای ورودی باز
**قاعده (اجباری):** `.exhaustive()` پیش‌فرض است. `.otherwise()` فقط وقتی مجاز است که ورودی واقعاً باز باشد (رشتهٔ دلخواه، رویداد provider بیرونی) یا شاخهٔ باقی‌مانده عمداً رد شود (PM-04). کنار هر `.otherwise()` یک comment بنویسید که چرا ورودی باز است. هرگز `.otherwise()` را برای ساکت کردن compiler روی union بسته نگذارید.

```ts
// بد
match(order.status).with("paid", ship).otherwise(() => null); // closed union, hides new statuses
// خوب
// open input: provider may add event types; unknown ones are ignored on purpose
match(webhook.type)
  .with("payment.succeeded", () => markPaid(webhook))
  .otherwise(() => undefined);
```
منبع: nexload-e-commerce `docs/architecture/CODING-STANDARDS.md:12`

### PM-03 · `match` برای یک شرط boolean ساده نیست
**قاعده (اجباری):** برای یک `if` ساده، guard یا early return از `match` استفاده نکنید. `match` برای انتخاب بین چند حالت یک مقدار است، نه جایگزین هر `if`.

```ts
// بد
match(isAdmin).with(true, () => renderPanel()).with(false, () => null).exhaustive();
// خوب
if (!isAdmin) return null;
return renderPanel();
```
منبع: nexload-e-commerce `docs/architecture/CODING-STANDARDS.md:15`

### PM-04 · جدول انتقال state با `match` روی tuple
**قاعده (توصیه):** انتقال state را با `match([state, event])` بنویسید تا جدول انتقال یک‌جا و خوانا باشد. انتقال نامجاز را صریح رد کنید. در این حالت `.otherwise()` که خطا می‌دهد مجاز است، چون پیش‌فرض نمی‌سازد، رد می‌کند. این قاعده بخش کد AS-04 را جایگزین می‌کند.

```ts
// بد
const allowed: Record<Status, Status[]> = { pending: ["paid"], paid: ["shipped"], shipped: [] };
if (!allowed[from].includes(to)) throw new InvalidTransitionError(from, to);
// خوب
export const nextOrderStatus = (from: OrderStatus, event: OrderEvent) =>
  match([from, event.type])
    .returnType<OrderStatus>()
    .with(["pending", "pay"], () => "paid")
    .with(["paid", "ship"], () => "shipped")
    .with([P.union("pending", "paid"), "cancel"], () => "cancelled")
    .otherwise(() => { throw new InvalidTransitionError(from, event.type); }); // reject, not default
```
منبع: `nexload/cto-review/references/architecture-and-decision-lenses.md:119-124`، تصمیم شما (پیش‌نویس ۲)

### PM-05 · رندر بر اساس status با `match`، نه زنجیر `&&`
**قاعده (توصیه):** در React، رندر بر اساس status یک union را با `match(...).exhaustive()` بنویسید، نه با چند `{x && ...}` یا ternary تودرتو. هر state دقیقاً یک خروجی دارد و state فراموش‌شده خطای compile می‌دهد. این قاعده بخش کد RE-06 را جایگزین می‌کند.

```tsx
// بد
{s.status === "loading" && <OrdersSkeleton />}
{s.status === "error" && <ErrorNotice message={s.message} />}
{s.status === "success" && (s.items.length ? <OrderTable rows={s.items} /> : <EmptyOrders />)}
// خوب
return match(s)
  .with({ status: "loading" }, () => <OrdersSkeleton />)
  .with({ status: "error" }, ({ message }) => <ErrorNotice message={message} />)
  .with({ status: "success", items: [] }, () => <EmptyOrders />)
  .with({ status: "success" }, ({ items }) => <OrderTable rows={items} />)
  .exhaustive();
```
منبع: `nexload/react/SKILL.md:56`، تصمیم شما (پیش‌نویس ۲)

### PM-06 · مصرف result union با `match`
**قاعده (توصیه):** نتیجه‌ای را که به‌صورت مقدار برمی‌گردد (ER-02) با `match` مصرف کنید تا هر code خطای اعلام‌شده یک شاخهٔ صریح داشته باشد. وقتی code تازه به قرارداد اضافه شود، همهٔ مصرف‌کننده‌ها خطای compile می‌گیرند.

```ts
// بد
if (!result.ok) {
  if (result.code === "OUT_OF_STOCK") return showStock();
  return showGenericError(); // PRICE_CHANGED silently generic
}
// خوب
return match(result)
  .with({ ok: true }, ({ value }) => goToPayment(value))
  .with({ ok: false, code: "OUT_OF_STOCK" }, () => showStock())
  .with({ ok: false, code: "PRICE_CHANGED" }, ({ newTotal }) => confirmPrice(newTotal))
  .exhaustive();
```
منبع: `nexload/code/references/behavior-and-correctness.md:9`، تصمیم شما (پیش‌نویس ۲)

### PM-07 · ts-pattern جای Zod نیست
**قاعده (اجباری):** ورودی نامطمئن اول با Zod parse می‌شود (TY-01). `isMatching` و `match` فقط بعد از parse، روی type مطمئن، برای narrowing به کار می‌روند. `isMatching` را اعتبارسنجی مرز اعتماد ندانید.

```ts
// بد — trust boundary without Zod
const body: unknown = await req.json();
if (isMatching({ type: "order.paid", id: P.string }, body)) await markPaid(body.id);
// خوب
const event = webhookSchema.parse(await req.json());
if (isMatching({ type: "order.paid" }, event)) await markPaid(event.id);
```
منبع: nexload-e-commerce `docs/architecture/CODING-STANDARDS.md:14`

### PM-08 · `P.union` و `P.select` به‌جای handler تکراری؛ handler کوتاه
**قاعده (توصیه):** چند حالت با رفتار یکسان را با `P.union` یکی کنید و مقداری را که handler لازم دارد با `P.select()` بگیرید، نه با destructure دوباره. handler یک عبارت کوتاه است. منطق بیش از چند خط را به تابع نام‌دار ببرید تا جدول `match` خوانا بماند.

```ts
// بد
.with({ status: "failed" }, (p) => retryPayment(p.id))
.with({ status: "expired" }, (p) => retryPayment(p.id))
// خوب
.with({ status: P.union("failed", "expired"), id: P.select() }, (id) => retryPayment(id))
```
منبع: nexload-e-commerce `docs/architecture/CODING-STANDARDS.md:13`

## ۶. خطاها و تاب‌آوری

### ER-01 · خطا فقط در مرزی که توانایی دارد؛ بلعیدن ممنوع
**قاعده (اجباری):** خطا را فقط در مرزی بگیر که بتواند آن را بازیابی، ترجمه یا غنی کند. در غیر این صورت بگذار با `cause` اصلی بالا برود. هرگز خطا را نبلع، موفقیت جعلی یا fallback مستندنشده برنگردان، خطای معنادار را با پیام عمومی عوض نکن و نشانه را با `try/catch`، `setTimeout` یا `.catch(() => undefined)` پنهان نکن.

```ts
// بد
try { await mailer.send(msg); } catch {}
return { ok: true }; // fabricated success
const work = persist(id).catch(() => undefined); // caller never sees failure
// خوب
try {
  return await db.load(id);
} catch (error) {
  throw new OrderLoadError(id, { cause: error });
}
```
منبع: `nexload/code/SKILL.md:49`، `nexload/code/references/behavior-and-correctness.md:9`

### ER-02 · نتیجهٔ مورد انتظار به‌صورت مقدار، نه exception
**قاعده (توصیه):** نتیجهٔ مورد انتظار (نبودِ رکورد، خطای دامنه‌ای اعلام‌شده) را به‌صورت مقدار برگردان: nullable، result union یا tuple `[err, data]` با code پایدار. فقط برای خطای غیرمنتظره throw کن، و قرارداد nullable یا result union موجود را هرگز به exception یا collection خالی تبدیل نکن. مصرف result union طبق PM-06 با `match` است.

```ts
// بد
async function findUser(id: string): Promise<User> {
  const [row] = await db.select().from(users).where(eq(users.id, id));
  if (!row) throw new NotFoundError(id); // expected absence as exception
  return row;
}
// خوب
async function findUser(id: string): Promise<User | null> {
  const [row] = await db.select().from(users).where(eq(users.id, id));
  return row ?? null;
}
```
منبع: `nexload/code/references/behavior-and-correctness.md:9`، `nexload/code/references/clean-code.md:68`

### ER-03 · شکست سریع روی پیکربندی نامعتبر
**قاعده (اجباری):** پیکربندی نامعتبر (secret خالی، کلید یا slug ناشناخته، URL خراب، عدد غیرمتناهی یا بازهٔ وارونه) را هنگام startup یا ساخت با خطای مشخص رد کن. هرگز warn-and-continue نکن، مقدار نامعتبر را به پیش‌فرض تبدیل نکن و امنیت را بی‌صدا پایین نیاور.

```ts
// بد
const timeoutMs = opts.timeoutMs || 3000; // NaN and -1 become 3000
if (!secret) log.warn("secret missing, sending unsigned requests");
// خوب
const env = EnvSchema.parse(process.env); // throws at boot
const timeoutMs = opts.timeoutMs ?? 3000;
if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
  throw new ConfigError("timeoutMs must be a positive finite number");
}
```
منبع: `payload-schema/develop/references/factory-error-contract.md:20-31`، `nexload/cto-review/references/architecture-and-decision-lenses.md:143`

### ER-04 · قرارداد خطا: code پایدار و بدنهٔ محدود
**قاعده (اجباری):** هر خطای اعلام‌شده را با code پایدار `UPPER_SNAKE_CASE`، status ثابت 4xx/5xx و پیام عمومی غیرخالی تعریف کن. بدنهٔ خطا هرگز متن خام exception، ورودی ردشده، SQL، DSN، stack، `cause` یا secret را نشان نمی‌دهد و هر خطای ناشناخته به 500 عمومی نگاشت می‌شود.

```ts
// بد
emailTaken: { status: 200, message: "" },
return Response.json(
  { message: err.message, stack: err.stack, cause: err.cause },
  { status: 500 },
);
// خوب
EMAIL_TAKEN: { status: 409, message: "Email is already registered." },
return Response.json(
  { code: "INTERNAL_SERVER_ERROR", message: "Internal server error" },
  { status: 500 },
);
```
منبع: `payload-operations/core/references/error-model.md:17`، `payload-operations/server/references/server-error-boundary.md:38-42`

### ER-05 · فراخوانی بیرونی: timeout، لغو و retry محدود
**قاعده (اجباری):** هر فراخوانی شبکه، DB یا RPC را با timeout قطعی اجرا کن و `AbortSignal` فراخواننده را تا انتها عبور بده. فقط کار گذرا و idempotent را retry کن: فقط روی status قابل retry، با تعداد کم، backoff نمایی با jitter و در یک لایه؛ mutation قابل retry باید idempotency key یا unique constraint داشته باشد، و retry بدون نیاز واقعی اضافه نکن.

```ts
// بد
const res = await fetch(url); // no timeout, caller abort ignored
for (let i = 0; i < 3; i++) {
  try { return await charge(card, amount); } catch {}
}
// خوب
const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(5000)]);
const res = await fetch(url, { signal });
// retry only 408/429/5xx, max 2, 200 * 2 ** n ms + jitter, one owning layer
await gateway.charge(total, { idempotencyKey: order.id, signal });
```
منبع: `nexload-reasoning/nexload-reasoning-design/references/failure-path-modeling.md:29-36`، `healthcheck/custom-checks/references/timeout-retry-and-errors.md:5-7`

### ER-06 · side effect بعد از commit؛ شکست جانبی نوشتن را خراب نمی‌کند
**قاعده (اجباری):** side effect‌ای را که نباید بعد از rollback رخ دهد (SMS، ایمیل، webhook، queue) بعد از commit اجرا کن، هرگز داخل transaction یا `beforeChange`/`beforeValidate`؛ برای تحویلی که باید از crash جان سالم ببرد ردیف outbox بنویس. شکست کار جانبی (cache، audit، اعلان) را log کن و نگذار نوشتن commit‌شده را شکست دهد یا مسدود کند.

```ts
// بد
beforeChange: [async ({ data }) => {
  await sms.send(data.phone, text); // sent even if the write rolls back
  return data;
}],
// خوب
afterChange: [({ doc, req }) => {
  // dropped on rollback; a throwing callback is logged, commit is unaffected
  runAfterCommit(req, `order-sms:${doc.id}`, () => sms.send(doc.phone, text));
  return doc;
}],
```
منبع: `payload-hooks/SKILL.md:48-54`، `payload-revalidate/SKILL.md:85`

## ۷. state، async و چرخهٔ عمر

### AS-01 · هر کار async مالک دارد
**قاعده (اجباری):** هر عملیات async را که تکمیل یا شکستش بخشی از قرارداد است await کنید؛ کار جداشدهٔ عمدی را با دلیل، گزارش خطا، لغو و رفتار shutdown مستند کنید. `void promise` و `.finally()` خطا را مدیریت نمی‌کنند؛ فقط کار مستقل را موازی کنید و ترتیب effectهای وابسته را حفظ کنید.

```ts
// بد
audit.write(entry); // floating
void flush(); // rejection has no owner
await Promise.all([createOrder(cart), chargeCard(orderId)]); // charge depends on order
// خوب
await audit.write(entry);
queue.enqueue(flush).catch((err) => log.warn({ err, event: "metrics.flush.failed" }, "Metrics flush failed"));
const order = await createOrder(cart);
await chargeCard(order.id);
```
منبع: `nexload/code/references/behavior-and-correctness.md:13`

### AS-02 · timeout، لغو و نتیجهٔ کهنه
**قاعده (اجباری):** به هر فراخوانی شبکه، query پایگاه‌داده و RPC یک timeout قطعی بدهید و `AbortSignal` را به هر عملیات قابل‌لغو پاس دهید؛ timeout به‌تنهایی لغو نیست. نتیجهٔ async کهنه را لغو یا نادیده بگیرید تا پاسخ کندتر state جدیدتر را بازنویسی نکند.

```ts
// بد
const res = await fetch(url); // no timeout, no signal
useEffect(() => { search(query).then(setResults); }, [query]); // older query can win
// خوب
const res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]) });
useEffect(() => {
  const ac = new AbortController();
  search(query, { signal: ac.signal }).then(setResults, ignoreAbort);
  return () => ac.abort();
}, [query]);
```
منبع: `nexload-reasoning/nexload-reasoning-design/references/failure-path-modeling.md:29`، `nexload/react/references/state-effects-and-runtime-boundaries.md:26`

### AS-03 · یک مالک و یک نویسنده برای هر state
**قاعده (اجباری):** هر state، config، policy و منبع چرخهٔ عمر باید دقیقاً یک مالک معتبر داشته باشد و ماژول‌های دیگر فقط از طریق command عمومی همان مالک تغییرش دهند. global تغییرپذیر پنهان یا singleton راحتی نسازید، وابستگی را با پارامتر یا factory بدهید، و ورودی یا config فراخواننده را mutate نکنید.

```ts
// بد
let currentTenant: string | undefined; // module-level, shared by all requests
options.retries ??= 3; // mutates the caller's config
await db.update(ordersTable).set({ status: "cancelled" }).where(eq(ordersTable.id, id)); // billing writes orders
// خوب
const settings = { ...defaults, ...options };
export function createQueue() { const items: Job[] = []; return { push: (job: Job) => items.push(job) }; }
await orders.cancel(id); // the order module's public command
```
منبع: `nexload-reasoning/nexload-reasoning-design/references/state-ownership.md:9`، `nexload/code/references/behavior-and-correctness.md:25`

### AS-04 · state حداقلی و چرخهٔ عمر به‌شکل state machine
**قاعده (اجباری):** فقط factهای canonical را ذخیره کنید و مقدار مشتق را محاسبه کنید، نه اینکه کپی‌اش را persist کنید. چرخهٔ عمر را با status تفکیک‌شده و جدول انتقال قطعی مدل کنید و انتقال برگشتی یا ترکیب ناممکن را رد کنید. جدول انتقال با ts-pattern نوشته می‌شود (PM-04).

```ts
// بد
order.status = input.status; // paid -> pending allowed
const [isLoading, setLoading] = useState(false);
const [error, setError] = useState<Error>(); // loading و error هم‌زمان ممکن است
// خوب
const total = lines.reduce((sum, line) => sum + line.qty * line.unitPrice, 0); // derived, not stored
const next = nextOrderStatus(order.status, event); // PM-04
```
منبع: `nexload/cto-review/references/architecture-and-decision-lenses.md:119-124`، `nexload/react/references/state-effects-and-runtime-boundaries.md:17-18`

### AS-05 · چرخهٔ عمر منابع و invalidation کش
**قاعده (اجباری):** برای timer، subscription، listener، connection، queue، cache و buffer که بیش از یک فراخوانی عمر می‌کنند یا رشد می‌کنند، مالک، cleanup و سقف اندازه تعریف کنید و در موفقیت و شکست (`finally`) آزادشان کنید، بدون اینکه خطای cleanup خطای اصلی را بپوشاند. هر cache یا store مشتق یک invalidation صریح می‌خواهد (write-through، event-driven، یا TTL فقط برای aggregate غیرحیاتی).

```ts
// بد
bus.on("order", handle); // never unsubscribed
const cache = new Map<string, Order>(); // module-level, unbounded, never invalidated
// خوب
const conn = await pool.connect();
try { return await work(conn); } finally { conn.release(); }
return { dispose: () => bus.off("order", handle) };
await setPrice(id, price); await cache.delete(`price:${id}`);
```
منبع: `nexload/code/references/behavior-and-correctness.md:25`، `nexload-reasoning/nexload-reasoning-design/references/state-ownership.md:30-36`

### AS-06 · تغییر پایدار اتمیک و امن در برابر race و تکرار
**قاعده (اجباری):** تغییر چندمرحله‌ای را در transaction یا مرز recovery دامنهٔ مالک اتمیک کنید و invariantهای قابل‌بیان در پایگاه‌داده (unique، foreign key، check، atomic claim) را در خود پایگاه‌داده اجبار کنید، نه فقط با hook یا `Map` درون‌پردازه‌ای. side effect خارجی را فقط بعد از commit اجرا کنید (outbox وقتی تحویل باید از crash جان سالم به در ببرد) و فقط کار گذرا و idempotent را با تلاش محدود، backoff و idempotency key متکی بر unique constraint دوباره اجرا کنید.

```ts
// بد
await wallets.debit(walletId, amount);
await orders.markPaid(orderId); // crash here: money gone, order unpaid
const inFlight = new Map<string, Promise<void>>(); // "dedupe" across 4 pods
// خوب
await db.transaction(async (tx) => {
  await wallets.debit(tx, walletId, amount);
  await orders.markPaid(tx, orderId);
  await outbox.insert(tx, { kind: "order.paid", orderId }); // worker delivers after commit
});
await payments.create({ orderId, amount }, { idempotencyKey: `order:${orderId}:pay` });
```
منبع: `nexload/code/references/behavior-and-correctness.md:17-21`، `payload/collection-design/references/doctrine-and-workflow.md:58-71`

## ۸. مرزهای API و اعتبارسنجی

### AP-01 · ورودی نامطمئن را یک‌بار در مبدأ parse کن
**قاعده (اجباری):** هر مقدار نامطمئن (HTTP، JSON، env، storage، URL، خروجی process، callback شخص ثالث، JS interop) را با نوع `unknown` بگیر و همان‌جا یک‌بار با schema زمان اجرا parse کن؛ env و config الزامی را در startup اعتبارسنجی کن تا نبودِ secret همان لحظه شکست بخورد. کد پایین‌دستی به خروجی parse اعتماد کند و دوباره parse یا `as` نکند.

```ts
// بد
const order = (await req.json()) as OrderInput; // a cast is not a parser
const secret = process.env.REVALIDATE_SECRET!; // fails on first request
function price(o: unknown) { return (o as Order).total; }
// خوب
const env = Env.parse(process.env); // startup: missing secret fails fast
const raw: unknown = await req.json();
const order = OrderInput.parse(raw); // ValidOrder from here on
function price(o: ValidOrder) { return o.total; } // no re-parse, no cast
```
منبع: `nexload/code/references/type-trust-boundaries.md:9-12`، `nexload/cto-review/references/architecture-and-decision-lenses.md:143`

### AP-02 · parse سخت‌گیرانه و بدون fail open
**قاعده (اجباری):** ورودی ساخت‌یافته را سخت‌گیرانه parse کن: نوع دقیق container، رد کلیدهای ناشناخته، متن یا code fence اضافه و عدد غیرمتناهی؛ کلید یا مسیر برگرفته از ورودی را فقط با lookup روی own property حل کن. پاسخ fetch را پیش از parse با `res.ok` بسنج و هرگز با پیش‌فرض‌های ساختگی fail open نکن.

```ts
// بد
const claim = JSON.parse(raw.slice(raw.indexOf('{'))); // strips surrounding prose
if (typeof body === 'object' && body !== null) use(body); // arrays pass too
const settings = { ...DEFAULTS, ...(await res.json()) }; // 500 body becomes settings
const handler = handlers[key]; // key = 'toString'
// خوب
const claim = z.strictObject({ id: z.string() }).parse(JSON.parse(raw));
if (!res.ok) throw new Error(`Settings fetch failed: ${res.status}`);
if (!Object.hasOwn(handlers, key)) return json(404, { error: 'unknown_handler' });
const handler = handlers[key];
```
منبع: `nexload/code/references/type-trust-boundaries.md:13`، `seo/references/integration.md:248`

### AP-03 · یک شکل canonical؛ قالب‌بندی فقط در خروجی
**قاعده (اجباری):** ورودی را هنگام دریافت normalize کن و فقط یک شکل canonical را که یک‌بار انتخاب شده ذخیره کن. تبدیل به قالب نمایش یا transport (مثلاً E.164 برای SMS) فقط در مرز خروجیِ نیازمند آن انجام شود.

```ts
// بد
await users.update(id, { mobile: form.mobile }); // '+۹۸ ۹۱۲ ۳۴۵ ۶۷۸۹' stored as typed
await sms.send(user.mobile.replace(/^0/, '+98')); // hand conversion
// خوب
const mobile = iranMobileSchema().parse(form.mobile); // '09123456789'
await users.update(id, { mobile });
view.mobile = formatIranMobile(user.mobile); // display only
await sms.send(toE164Mobile(user.mobile)); // SMS gateway boundary
```
منبع: `persian/SKILL.md:26-30`، `payload-fields/iranian-fields/SKILL.md:52-54`

### AP-04 · اعتبارسنجی پیش از هر side effect
**قاعده (اجباری):** ورودی را پیش از هر side effect (شبکه، cache، DB، handler) اعتبارسنجی کن و batch را یکجا بپذیر یا یکجا رد کن. اعتبارسنجی سرور همیشه مرجع است، حتی وقتی client پیش‌اعتبارسنجی می‌کند.

```ts
// بد
await fetch(url, { method: 'POST', body: JSON.stringify(value) }); // let the server figure it out
for (const t of targets) if (isSafe(t)) revalidateTag(t); // half the batch applied
// خوب
const r = await Input.safeParseAsync(value);
if (!r.success) throw inputValidationFailed(r.error); // 422, no request sent
if (targets.some(isUnsafe)) return json(400, { error: 'unsafe_target' }); // zero cache calls
for (const t of targets) revalidateTag(t);
```
منبع: `payload-operations/client/references/response-handling.md:6`، `payload-fields/money/SKILL.md:57`

### AP-05 · ترتیب ثابت بررسی request
**قاعده (اجباری):** در هر handler این ترتیب را رعایت کن: سقف transport (content-type → 415، حجم body شامل بایت‌های دریافتی stream → 413)، authentication (401)، authorization (403)، شکل ورودی و اندازهٔ batch (400)، lookup (404)، سپس اجرا. authentication را جای authorization نگیر، به کلید ارسالی client به‌تنهایی اعتماد نکن و اگر access callback خطا داد fail closed شو.

```ts
// بد
const { ids } = await req.json(); // any size, runs before auth, throws on null
if (!req.user) return json(401, { error: 'unauthorized' });
// خوب
if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return json(413, { error: 'payload_too_large' });
if (!req.user) return json(401, { error: 'unauthorized' });
if (!(await canAccess(req))) return json(403, { error: 'forbidden' }); // a throw ends in generic 500
const r = Input.safeParse(await readJsonCapped(req, MAX_BYTES)); // caps streamed bytes too
if (!r.success) return json(400, { error: 'invalid_input' }); // null body, bad shape, batch size
```
منبع: `payload-fields/slug/references/generator-security.md:11-22`، `payload-operations/server/SKILL.md:53`

### AP-06 · قرارداد خروجی صریح و خطای اعلام‌شده
**قاعده (اجباری):** هر پاسخ را با output schema جدا از input schema encode کن تا کلیدهای مدل‌نشده حذف شوند؛ `.passthrough()` یا `z.looseObject` فقط وقتی exposure عمدی است. فقط خطاهای declared از مرز رد شوند و هر exception دیگر log شود و به 500 عمومی بدون stack و cause تبدیل شود.

```ts
// بد
return Response.json(user); // includes passwordHash
return orderInputSchema.parse(populatedOrder); // input schema expects customer: id
catch (err) { return json(500, { message: err.message, stack: err.stack }); }
// خوب
const UserOut = z.object({ id: z.string(), name: z.string() }); // strips the rest
return Response.json(UserOut.parse(user));
catch (err) {
  logger.error({ event: 'orders.get.failed', err }, 'Get order failed');
  return json(500, { error: 'INTERNAL_SERVER_ERROR' });
}
```
منبع: `payload-operations/server/SKILL.md:54,65`، `payload-schema/use/SKILL.md:57`

## ۹. امنیت

### SC-01 · ورودی نامطمئن را در مرز اعتبارسنجی کن
**قاعده (اجباری):** داده‌ی شبکه، storage، env، JSON پارس‌شده، خروجی process و مقادیر بی‌تایپ کتابخانه‌ها را با نوع `unknown` بگیر و پیش از منطق کسب‌وکار، شکل runtime و اندازه‌ی آن را اعتبارسنجی کن. `as` اعتبارسنجی نیست. کلید نامطمئن را فقط با `Object.hasOwn` در registry جست‌وجو کن و envelope خطای جعلی یا ناهمخوان طرف راه دور را به خطای عمومی امن تبدیل کن.

```ts
// بد
const input = (await req.json()) as OrderInput;
const gen = registry[input.generator]; // 'toString' resolves to a function
// خوب
const raw: unknown = await req.json();
const input = OrderInput.parse(raw);
const gen = Object.hasOwn(registry, input.generator) ? registry[input.generator] : undefined;
if (!gen) return notFound();
```
منبع: `nexload/code/references/type-trust-boundaries.md:9-16`، `payload-operations/core/SKILL.md:75`

### SC-02 · مجوز در سرور، پیش‌فرض بسته
**قاعده (اجباری):** مجوز را در سرور اعمال کن، پیش‌فرض را deny بگذار و دسترسی عمومی را فقط با override صریح برای هر operation باز کن. پنهان‌کردن دکمه، لاگین‌بودن کاربر یا URL خصوصی مجوز نیست. احراز هویت را به framework بسپار (JWT، cookie و API key را دستی parse نکن) و Local API را از طرف caller با `{ overrideAccess: false, req }` اجرا کن.

```ts
// بد
{isAdmin && <DeleteButton />} // no server-side check
const token = req.headers.get('authorization')?.split(' ')[1];
await req.payload.find({ collection: 'orders', where }); // overrideAccess defaults to true
// خوب
access: { default: ({ req }) => !!req.user, overrides: { publicGroup: { publicOp: () => true } } }
await req.payload.find({ collection: 'orders', where, overrideAccess: false, req });
```
منبع: `payload-operations/server/SKILL.md:69`، `nexload/design-context/references/codebase-analysis.md:43`

### SC-03 · مرز server/client
**قاعده (اجباری):** secret، callback سرور، SDK provider، داده‌ی داخلی خطا و import مخصوص Node را هرگز از entrypoint مرورگر، client props یا Admin عبور نده. به client فقط شناسه‌ی JSON-safe بده.

```ts
// بد
clientProps: { generate: (s: string) => openai.chat(s), apiKey: process.env.OPENAI_KEY }
// src/browser.ts
import { readFileSync } from 'node:fs';
// خوب
clientProps: { generator: 'aiSlug' } // server resolves the id
// src/browser.ts
export { formatPrice } from './format.js';
```
منبع: `nexload/package/SKILL.md:54`، `nexload/package/SKILL.md:48`

### SC-04 · secret و PII نه در log، نه در metric
**قاعده (اجباری):** credential، token، OTP، PII (تلفن، ایمیل، کد ملی، PAN، Sheba)، body درخواست و پاسخ، payload provider و متن خام خطا را هرگز در log، diagnostics، audit یا label متریک نگذار. label متریک را bounded و کم‌کاردینالیتی نگه دار و شناسه‌های بی‌کران مثل `userId`، `requestId` یا URL را به آن نبر.

```ts
// بد
log.error({ event: 'payment.charge.failed', body: await res.text(), phone: user.phone }, 'Payment failed');
counter.inc({ userId, url: req.url, error: String(err) });
// خوب
log.error({ event: 'payment.charge.failed', orderId, status: res.status }, 'Payment failed');
counter.inc({ dependency: 'postgres', status: 'error' });
```
منبع: `logger/SKILL.md:38`، `healthcheck/custom-checks/SKILL.md:51-52`

### SC-05 · خروجی حداقلی در مرز serialize
**قاعده (اجباری):** فیلدهای خروجی را با schema سخت allowlist کن و پیش از افزودن protection، فیلد غیرضروری را حذف کن. cause، stack و متن خطای ناشناخته را به caller نده و خطای ناشناخته را عمومی نگه دار.

```ts
// بد
output: z.looseObject({ id: z.string() }), // returns the whole user doc
return json(500, { message: err.message, stack: err.stack });
// خوب
output: z.object({ id: z.string(), email: z.email() }),
return json(500, { code: 'INTERNAL_SERVER_ERROR' });
```
منبع: `payload-operations/core/SKILL.md:75`، `healthcheck/diagnostics-security/SKILL.md:34`

### SC-06 · نبود secret یعنی شکست، نه حالت باز
**قاعده (توصیه):** secret و config امنیتی لازم را هنگام startup بخوان و اگر خالی یا فقط whitespace بود، fail fast کن. نبود credential یا داده‌ی proxy نباید به حالت unsigned یا محافظت‌نشده برسد؛ درخواست را fail closed رد کن (مثلاً `401`).

```ts
// بد
createRevalidator({ url, secret: process.env.WEB_REVALIDATION_SECRET }); // undefined -> unsigned
if (!ip) return next(); // allow when proxy header is missing
// خوب
const secret = process.env.WEB_REVALIDATION_SECRET?.trim();
if (!secret) throw new Error('WEB_REVALIDATION_SECRET is required');
if (!ip) return unauthorized();
```
منبع: `payload-revalidate/SKILL.md:95`، `healthcheck/diagnostics-security/SKILL.md:43`

### SC-07 · جلوگیری از تزریق در HTML، script، CSS و URL
**قاعده (اجباری):** محتوای کاربر را بدون اعتبارسنجی در مقدار CSS یا URL نگذار و HTML خام را فقط وقتی render کن که sanitize شده و مالکیتش روشن است. هرگز خروجی `JSON.stringify` را مستقیم در `<script>` تزریق نکن؛ خروجی escape‌شده را فقط وقتی non-null است render کن.

```ts
// بد
<div dangerouslySetInnerHTML={{ __html: comment.body }} />
<div style={{ backgroundImage: `url(${user.avatarUrl})` }} />
<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />
// خوب
<div dangerouslySetInnerHTML={{ __html: sanitizeRichText(cmsHtml) }} />
const src = toSafeImageUrl(user.avatarUrl); // allowlisted origin or null
{jsonLd ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} /> : null}
```
منبع: `nexload/design/SKILL.md:56`، `nexload/react/SKILL.md:56`

## ۱۰. لاگ‌گیری

### LG-01 · یک logger پیکربندی‌شده، بدون console
**قاعده (اجباری):** در هر ماژول یک بار `logger.child({ module })` از `@nexload-sdk/logger` بسازید و هرگز از `console.*` یا ساخت مستقیم pino استفاده نکنید. `configureLogger` را فقط یک بار در نقطهٔ ورود هر runtime صدا بزنید (`instrumentation.ts` در Next.js، فایل ورودی سرویس، پیش از `buildConfig()` در Payload)؛ کتابخانه‌ها و پکیج‌ها هرگز آن را صدا نمی‌زنند.

```ts
// بد
console.log('Order placed');
const log = pino();
configureLogger({ service: 'seo' }); // inside packages/seo/src
// خوب
import { logger } from '@nexload-sdk/logger';
const log = logger.child({ module: 'orders' });
// configureLogger: once, in instrumentation.ts or the service entry file
```
منبع: `logger/SKILL.md:39`، `logger/SKILL.md:59`

### LG-02 · لاگ فقط در مرزها
**قاعده (اجباری):** فقط در مرزها لاگ بنویسید: درخواست ورودی، فراخوانی خروجی، اجرای job، تغییر وضعیت دامنه و چرخهٔ عمر process؛ توابع خالص و getterها لاگ ندارند. در حلقه‌ها نتیجه را جمع بزنید و بعد از حلقه یک بار لاگ کنید؛ برای هر درخواست و هر اجرای job دقیقاً یک خلاصهٔ `info` بنویسید و health check موفق را لاگ نکنید.

```ts
// بد
for (const job of jobs) log.info({ event: 'sms.job.scanned' }, 'Scanned job');
log.info({ event: 'health.check.passed' }, 'Healthy');
// خوب
let sent = 0, failed = 0;
for (const job of jobs) (await send(job)) ? sent++ : failed++;
log.info({ event: 'sms.job.completed', scanned: jobs.length, sent, failed }, 'SMS job completed');
```
منبع: `logger/SKILL.md:34`، `logger/SKILL.md:42-55`

### LG-03 · هر خطا دقیقاً یک بار
**قاعده (اجباری):** کدی که خطا را rethrow یا return می‌کند هرگز آن را لاگ نمی‌کند؛ کدی که خطا را handle می‌کند (fallback، retry، swallow) همان‌جا یک بار با `{ err }` لاگ می‌کند. wrapper بیرونی درخواست یا job خطای منتشرشده را یک بار با `{ err, event, outcome: 'failure', durationMs }` لاگ می‌کند (`error` برای خطای غیرمنتظره، `warn` برای خطای مورد انتظار)؛ adapter هر تلاش مجدد را با `warn` و `attempt` لاگ می‌کند و شکست نهایی را به handler می‌سپارد.

```ts
// بد
async function pay(id: string) {
  try { return await gateway.verify(id); }
  catch (err) { log.error({ err, event: 'order.payment.failed' }, 'Payment failed'); throw err; }
}
// خوب
async function pay(id: string) { return gateway.verify(id); } // propagate, no log
// outermost wrapper only:
catch (err) { log.error({ err, event: 'order.request.failed', outcome: 'failure', durationMs }, 'Order request failed'); throw err; }
```
منبع: `logger/SKILL.md:35`، `logger/references/level-and-event-rules.md:15`

### LG-04 · سطح بر اساس معنا، رویداد با نام پایدار
**قاعده (اجباری):** سطح را از روی معنا انتخاب کنید (`fatal` توقف process، `error` شکست غیرمنتظره، `warn` افت کیفیت/retry/fallback/شکست احراز هویت، `success` نقطهٔ عطف کسب‌وکار، `info` چرخهٔ عمر یا خلاصه، `debug` ورودی ردشده، `trace` جزئیات زیاد) و خروجی‌های مورد انتظار 4xx را هرگز با `error` لاگ نکنید. نام رویداد را به شکل پایدار و lowercase `domain.entity.action` با فعل گذشته بنویسید، مقادیر پویا را در فیلدها بگذارید و پیام انسانی کوتاه و ثابت را آرگومان دوم بدهید.

```ts
// بد
log.error({ event: 'validation.failed' }, 'Invalid phone input');
log.info({ event: 'VerifyPayment' }, 'Verified order ' + orderId);
// خوب
log.debug({ event: 'order.input.rejected', requestId }, 'Invalid order input');
log.success({ event: 'order.payment.verified', orderId }, 'Payment verified');
```
منبع: `logger/references/level-and-event-rules.md:3-13`، `logger/references/level-and-event-rules.md:19`

### LG-05 · فیلدهای امن و context درخواست
**قاعده (اجباری):** فقط شناسه‌ها و metadata مجاز مرز (`orderId`، `userId`، `provider`، `requestId`، `traceId`) را لاگ کنید و برای عملیات زمان‌دار `durationMs` و `outcome` (`success|failure|retry`) و برای retry فیلد `attempt` بگذارید. هرگز secret، password، token، API key، کد OTP، شمارهٔ تلفن، ایمیل، کد ملی/کارت/شبا، body درخواست یا سند و payload سرویس‌دهنده را لاگ نکنید؛ handler را در `withLogContext({ requestId, traceId }, handler)` بپیچید و `traceHeaders()` را به فراخوانی‌های خروجی بفرستید.

```ts
// بد
log.info({ event: 'otp.code.sent', phone, code }, 'OTP sent');
log.debug({ event: 'order.input.rejected', body: req.body }, 'Invalid order input');
await fetch(url, { headers }); // trace lost
// خوب
log.warn({ event: 'sms.delivery.retried', provider: 'kavenegar', attempt: 2, outcome: 'retry', durationMs }, 'SMS delivery retried');
return withLogContext({ requestId, traceId: resolveTraceId(request.headers) }, () =>
  fetch(url, { headers: { ...headers, ...traceHeaders() } }));
```
منبع: `logger/SKILL.md:38`، `logger/SKILL.md:40`

## ۱۱. API package و انتشار

### PK-01 · هر package مالک یک قابلیت
**قاعده (اجباری):** هر package را مالک یک قابلیت منسجم کنید که در یک جمله نام‌پذیر باشد؛ هرگز package از نوع `utils`، `common` یا `manager` نسازید. پیش از ساخت package تازه بررسی کنید که package موجودی مالک این قابلیت نباشد و مرز مصرف‌کننده، runtime یا انتشار جداگانه‌ای وجود داشته باشد.

```ts
// بد
// packages/common/src/index.ts
export { slugify, toJalali, fetchJson } from './helpers.js';
// خوب
// packages/payload-fields/src/money/index.ts: مالک موجود گسترش می‌یابد
export function moneyField(options: MoneyFieldOptions): NumberField { /* ... */ }
```
منبع: `nexload/package/SKILL.md:44`، `nexload/package/references/ownership-and-runtime-boundaries.md:5-12`

### PK-02 · سطح export کمینه
**قاعده (اجباری):** فقط سطح پشتیبانی‌شده برای مصرف‌کننده را export کنید و helperها، registryها و internalها را خصوصی نگه دارید؛ هرگز چیزی را برای راحتی تست export نکنید. `export *` را فقط برای ماژولی به کار ببرید که تمامش عمومی است، و typeهای خود package را قرارداد قرار دهید، نه type کتابخانه‌ی ثالث را.

```ts
// بد
export * from './core/manager.js'; // helperهای داخلی هم بیرون می‌روند
export { featureRegistry } from './registry.js'; // فقط برای تست
export declare function check(): Promise<AxiosResponse>; // type از axios
// خوب
export { createEditor } from './create-editor.js';
export interface ProbeResult { status: 'up' | 'down'; durationMs: number }
```
منبع: `nexload/package/SKILL.md:37`، `nexload/package/references/public-api-and-exports.md:27-28`

### PK-03 · مرز runtime در هر entrypoint
**قاعده (اجباری):** هیچ entrypoint نباید حتی به‌صورت transitive کدی خلاف runtime اعلام‌شده‌اش import کند: root امن برای سرور کد client-only ندارد و entrypoint مرورگر کد server-only ندارد. برای هر runtime یا وابستگی سنگین اختیاری یک subpath جدا با نام مصرف‌محور بسازید، و هرگز secret، callback سرور یا داده‌ی خطای داخلی را از entrypoint مرورگر یا Admin عبور ندهید.

```ts
// بد
// src/index.ts (مستند به‌عنوان browser-safe)
export { payloadFields } from './payload/compile.js'; // payload را می‌کشد
// خوب
// src/payload/index.ts -> export map: "./payload"
export { payloadFields } from './compile.js';
```
منبع: `nexload/package/SKILL.md:48`، `nexload/package/SKILL.md:54`

### PK-04 · فقط از subpath مستند import کنید
**قاعده (اجباری):** هرگز به `src`، internalهای `dist` یا symbolهای خصوصی package دیگر deep-import نکنید و مستقیم به وابستگی transitive یک framework تکیه نکنید. فقط از exportهای مستند و رسمی استفاده کنید.

```ts
// بد
import { formatMoney } from '@nexload-sdk/payload-fields/dist/money/index.js';
// خوب
import { formatMoney } from '@nexload-sdk/payload-fields/money';
```
منبع: `payload-operations/core/references/package-boundaries.md:15`، `payload-editor/core/references/payload-compatibility.md:5`

### PK-05 · package.json راست‌گو
**قاعده (اجباری):** `package.json` باید artifact منتشرشده را دقیق توصیف کند: `files`، `exports`، typeها، `engines`، `sideEffects` و وابستگی‌ها. هر import زمان اجرا را در `dependencies`، ابزار build و test را در `devDependencies` و hostهای مشترک (React، Payload، Zod) را در `peerDependencies` با بازه‌ی مبتنی بر شواهد سازگاری اعلام کنید؛ هرگز با وجود import CSS یا اثر زمان import، `sideEffects: false` نگذارید.

```jsonc
// بد
"dependencies": { "react": "^19.0.0", "vitest": "^2" },
"sideEffects": false // در حالی که index فایل './styles.css' را import می‌کند
// خوب
"peerDependencies": { "react": ">=19 <20", "zod": ">=4.1.0 <5" },
"devDependencies": { "vitest": "^2" },
"sideEffects": ["./dist/styles.css"]
```
منبع: `nexload/package/SKILL.md:49`، `nexload/package/references/metadata-compatibility-and-delivery.md:5-8`

### PK-06 · قرارداد سازگاری و SemVer
**قاعده (اجباری):** export map، subpathها، typeهای عمومی، رفتار مستند و فرمت‌های ذخیره‌شده را قرارداد سازگاری بدانید و نگذارید جابه‌جایی داخلی یک import پشتیبانی‌شده را بشکند. SemVer را بر اساس اثر روی مصرف‌کننده تعیین کنید (تغییر شکل خروجی، پیش‌فرض، ترتیب یا policy یعنی major) و هرگز بدون درخواست صریح، نسخه یا changelog را دستی تغییر ندهید یا publish نکنید.

```ts
// بد
// slugField اکنون یک field برمی‌گرداند نه tuple -> انتشار با patch
// خوب
// slugField اکنون یک field برمی‌گرداند نه tuple -> انتشار با major
// فایل منتقل شد؛ export map همچنان './server' را به مسیر تازه‌ی dist می‌برد
```
منبع: `nexload/package/SKILL.md:46`، `nexload/package/references/metadata-compatibility-and-delivery.md:30`

## ۱۲. تست و تأیید صحت

### TS-01 · lint و typecheck بدون خطا، بدون تضعیف بررسی‌ها
**قاعده (اجباری):** هر کد جدید یا تغییرکرده باید با `@nexload-sdk/eslint-config` و `@nexload-sdk/typescript-config` بدون هیچ خطایی پاس شود. هرگز برای سبز کردن بررسی، قانون lint را خاموش نکنید، schema را شل نکنید یا baseline را به‌روز نکنید؛ علت را در منبع اصلی رفع کنید و هر استثنا را با توجیه مستند در همان خط بنویسید.

```ts
// بد
/* eslint-disable */
const order = (await res.json()) as any;
// خوب
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- legacy-sdk types parse() as any; narrowed below
const raw = legacySdk.parse(body);
const order = parseOrder(raw);
```
منبع: `nexload/code/SKILL.md:45`، `nexload/design-context/SKILL.md:66-67`

### TS-02 · اول تست شکست‌خورده از راه API عمومی
**قاعده (اجباری):** هر تغییر را با تستی شروع کنید که از راه export عمومی یا subpath مستندشده (نه internals) شکست می‌خورد. برای bug fix، اول خطا را با ارزان‌ترین بررسی قطعی بازتولید کنید و نشان دهید همان بازتولید پس از fix پاس می‌شود.

```ts
// بد
import { roundMinor } from '../src/money/round';
it('rounds', () => expect(roundMinor(1.005)).toBe(101));
// خوب
import { formatPrice } from '@nexload-sdk/x';
it('keeps 2 fraction digits (bug #212)', () => {
  expect(formatPrice(12.345, { fractionDigits: 2 })).toBe('12.35'); // fails before the fix
});
```
منبع: `payload-schema/develop/SKILL.md:32`، `nexload-reasoning/nexload-reasoning-execution/SKILL.md:107`

### TS-03 · فقط مرز خارجی را fake کنید
**قاعده (اجباری):** هرگز واحد تحت تست را mock نکنید؛ فقط client خارجی را با fake قطعیِ درون‌حافظه‌ای (recorder یا transport) جایگزین کنید و URL، header، body، signal و ترتیب فراخوانی را دقیق assert کنید. برای log از `createTestLogger` در `@nexload-sdk/logger/testing` استفاده کنید، نه spy روی `console`.

```ts
// بد
vi.mock('./send-order'); // the unit under test
vi.spyOn(console, 'log');
// خوب
const calls: Request[] = [];
const fetchFake: typeof fetch = async (input, init) => (calls.push(new Request(input, init)), new Response('{}'));
await sendOrder(order, { fetch: fetchFake });
expect(calls[0]?.url).toBe('https://api.example.com/orders');
expect(calls[0]?.method).toBe('POST');
```
منبع: `healthcheck/custom-checks/references/testing-patterns.md:16`، `logger/references/api-contract.md:40`

### TS-04 · مسیرهای غیرخوش‌بینانه و assertion دقیق
**قاعده (توصیه):** هر مسیری را که تغییر به آن می‌رسد پوشش دهید: ورودی ناقص، آرایه‌ای، null، تکراری، هم‌زمان، cleanup و مقادیر مرزی؛ مسیر شکست را هم تست کنید (rollback بدون side effect، نشت نکردن secret در خروجی). مقدار دقیق assert کنید نه بازه‌ی شل، و هر قرارداد مستقل را در تست جداگانه بنویسید.

```ts
// بد
it('parses valid order', () => expect(parseOrder(valid)).toBeTruthy());
expect(res.status < 500).toBe(true);
// خوب
it('rejects array payload', () => expect(parseOrder([])).toBeNull());
it('sends no SMS when create fails', async () => {
  await expect(createOrder(invalidOrder)).rejects.toThrow();
  expect(sms.sent).toHaveLength(0);
});
```
منبع: `nexload/code/SKILL.md:54`، `payload-hooks/SKILL.md:121`

### TS-05 · تست قطعی با seamهای تزریقی
**قاعده (توصیه):** ساعت، `now`، runtime و ریشه‌ی فایل‌سیستم را از راه seam عمومی تزریق کنید و در تست وضعیت زنده‌ی ماشین را نخوانید.

```ts
// بد
formatRelativeTime(date); // depends on Date.now()
readContainerResourceSnapshot(); // reads the live /sys/fs/cgroup
// خوب
formatRelativeTime(date, { now: new Date('2025-01-01T00:00:00Z') });
readContainerResourceSnapshot({ root: tmpDir, platform: 'linux' });
```
منبع: `healthcheck/container-resources/references/test-fixtures.md:3`، `persian/references/api-contract.md:62`

### TS-06 · بدون اجرای بررسی، ادعای «تمام شد» ممنوع
**قاعده (اجباری):** پیش از اعلام اتمام، build، lint، typecheck و تست هر پکیج لمس‌شده را روی revision فعلی اجرا کنید و خروجی را بخوانید؛ شواهد کهنه معتبر نیست. وضعیت هر بررسی را صریح گزارش کنید (passed، failed، skipped، unavailable) و هر ادعا را به دستور دقیق و خروجی مشاهده‌شده گره بزنید؛ بررسیِ دردسترس‌نبوده یعنی unverified، نه موفقیت.

سناریو: بد: «تست‌ها دیروز پاس شد» پس از ویرایش امروز، یا «همه‌چیز سبز است» پس از cache hit در turbo. خوب: `pnpm -C packages/logger test` → `42 passed`؛ `test:postgres` skipped (no DB)؛ validator در دسترس نبود → validation unverified.

منبع: `nexload/code/SKILL.md:67`، `nexload/cto-review/SKILL.md:81`

### TS-07 · شواهد هم‌اندازه‌ی ادعا
**قاعده (اجباری):** دامنه‌ی شواهد را با ادعا تطبیق دهید: build فقط کامپایل را ثابت می‌کند و unit test فقط قرارداد اجراشده‌ی خودش را. یکپارچگی، خروجی runtime واقعی می‌خواهد (HTTP status، header، اجرای مرورگر) و export عمومی، import از tarball در consumer تمیز؛ fixture، screenshot یا کدِ ظاهراً accessible اثبات کارکرد واقعی یا accessibility نیست.

سناریو: بد: «`tsc` پاس شد، پس فیچر کار می‌کند» یا «کامپوننت WCAG AA است» از روی خواندن JSX. خوب: `curl -sI localhost:3000/old-path` → `308` با `Location`؛ برای export جدید، `pnpm pack` و سپس `import('@nexload-sdk/x/server')` در consumer تمیز.

منبع: `nexload-reasoning/nexload-reasoning-execution/SKILL.md:104-108`، `nexload/package/SKILL.md:58`

## ۱۳. React

### RE-01 · رندر خالص و memo فقط برای کارایی
**قاعده (اجباری):** در رندر و Hookها هیچ مقدار غیرمحلی را تغییر ندهید و هیچ کار بیرونی (track، fetch، نوشتن در storage) انجام ندهید. `useMemo` و `useCallback` را فقط با شواهد پروفایل برای کارایی اضافه کنید؛ درستی رفتار نباید به cache آن‌ها وابسته باشد.

```ts
// بد
items.sort(byPrice); // داده‌ی والد را در رندر تغییر می‌دهد
analytics.track('cart-view'); // اثر بیرونی در رندر
const onPay = useCallback(pay, []); // برای شکستن حلقه‌ی effect
// خوب
const sorted = [...items].sort(byPrice);
const onPay = () => pay(cartId);
```
منبع: `nexload/react/SKILL.md:45`، `nexload/react/references/state-effects-and-runtime-boundaries.md:20`

### RE-02 · هر کار در جای علت خودش
**قاعده (اجباری):** مقدار مشتق را در رندر حساب کنید، فرمان کاربر را در event handler اجرا کنید و effect را فقط برای همگام‌سازی با سیستم بیرونی به کار ببرید. برای کپی props در state، مشتق‌گرفتن یا واکنش به کلیک effect ننویسید؛ برای reset کردن state هنگام تغییر هویت از `key` استفاده کنید.

```tsx
// بد
useEffect(() => setActive(items.filter((i) => i.active)), [items]);
useEffect(() => { if (clicked) submitOrder(cartId); }, [clicked]);
useEffect(() => setDraft(user), [user.id]);
// خوب
const active = items.filter((i) => i.active);
const onPay = () => submitOrder(cartId);
<ProfileForm key={user.id} user={user} />
```
منبع: `nexload/react/SKILL.md:47`، `nexload/react/references/state-effects-and-runtime-boundaries.md:5-13`

### RE-03 · state کمینه، یک مالک، یک status
**قاعده (اجباری):** فقط واقعیت‌های canonical کمینه را در state نگه دارید، برچسب‌ها و booleanها را در رندر مشتق کنید و هر مقدار مشترک را به یک مالک در نزدیک‌ترین والد مشترک بسپارید. جریانی را که گذار دارد با یک union تفکیک‌شده روی `status` مدل کنید، نه با چند boolean مستقل.

```ts
// بد
const [isEmpty, setIsEmpty] = useState(true);
const [isSaving, setIsSaving] = useState(false);
const [error, setError] = useState<string | null>(null); // saving و error هم‌زمان ممکن است
// خوب
const isEmpty = items.length === 0;
type Save = { status: 'idle' | 'saving' | 'saved' } | { status: 'error'; message: string };
const [save, setSave] = useState<Save>({ status: 'idle' });
```
منبع: `nexload/react/SKILL.md:46`، `nexload/react/references/state-effects-and-runtime-boundaries.md:17-18`

### RE-04 · effect کامل و promise بی‌صاحب ممنوع
**قاعده (اجباری):** همه‌ی وابستگی‌های reactive را در deps بیاورید، برای هر subscription، timer و setup امری cleanup بنویسید و نتیجه‌ی async کهنه را abort یا نادیده بگیرید. هیچ promiseی را در event handler رها نکنید؛ rejection را بگیرید و state خطا را رندر کنید.

```tsx
// بد
useEffect(() => {
  setInterval(() => poll(query), 5000); // بدون cleanup، query در deps نیست
}, []);
<button onClick={() => void generate()}>ساخت</button> // خطا بی‌صدا گم می‌شود
// خوب
useEffect(() => {
  const ctrl = new AbortController();
  fetch(searchUrl(query), { signal: ctrl.signal }).then((r) => r.json()).then(setResults)
    .catch((e: unknown) => { if (!ctrl.signal.aborted) setError(e); });
  return () => ctrl.abort();
}, [query]);
```
منبع: `nexload/react/SKILL.md:47`، `nexload/react/references/state-effects-and-runtime-boundaries.md:24-27`

### RE-05 · مرز کلاینت کوچک و امن
**قاعده (اجباری):** `"use client"` را روی کوچک‌ترین زیردرخت تعاملی بگذارید که state، effect، handler یا API مرورگر لازم دارد. از سرور به کامپوننت کلاینت فقط props سریال‌پذیر بفرستید (نه callback، نه secret) و کامپوننت کلاینت را فقط از subpath جدا (مثل `./admin/*`) export کنید، نه از root سرور-امن.

```ts
// بد
'use client'; // کل صفحه، فقط برای یک onClick
export { SlugField } from './admin/slug-field'; // در src/index.ts
clientProps: { generate: slugify, apiKey: process.env.SLUG_API_KEY }
// خوب
// product-page.tsx (server) فقط <AddToCartButton /> از add-to-cart-button.tsx ('use client') را رندر می‌کند
Field: '@nexload-sdk/payload-fields/admin/slug-field#SlugField'
clientProps: { generatorKey: 'product-slug' } // سرور generator را با کلید پیدا می‌کند
```
منبع: `nexload/react/SKILL.md:31`، `nexload/react/references/payload-admin-and-verification.md:7`

### RE-06 · stateهای هر قابلیت و پیام قابل‌اقدام
**قاعده (اجباری):** برای هر قابلیتی که کامپوننت با آن روبه‌رو می‌شود stateهای لازمش را پیاده کنید: داده‌ی async (loading، error، empty)، mutation (loading، error، success، disabled)، فرم، دسترسی و تأیید عمل مخرب. پیام هر state را واضح و فارسی بنویسید: چه شد، چه باقی ماند و کاربر بعد چه کند. رندر بر اساس status طبق PM-05 با `match` است.

```tsx
// بد
<button onClick={() => api.delete(id)}>Delete</button>
setError('Request failed with status 409');
return <OrderTable rows={data!.items} />;
// خوب
<button disabled={del.status === 'loading'} onClick={confirmDelete}>حذف</button>
setError('پرداخت ناموفق بود. سبد شما ذخیره شد؛ کارت دیگری امتحان کنید.');
```
منبع: `nexload/react/SKILL.md:56`، `nexload/react/references/payload-admin-and-verification.md:15`

### RE-07 · قرارداد و محل فایل کامپوننت
**قاعده (توصیه):** هر کامپوننت مهم فایل `.comp.tsx` خودش را دارد، با named export و نوع props نام‌دار. زیرکامپوننت و helper اول محلی در همان فایل نوشته می‌شوند و فقط طبق CD-08 به فایل `_` کنارش می‌روند. چیزی را فقط برای راحتی تست export نکنید.

```tsx
// بد: ProductCard.tsx
export default function ({ product }: any) { return <article>{product.name}</article>; }
export function formatPrice(n: number) { return n.toLocaleString('fa-IR'); } // فقط برای تست
// خوب: modules/products/card.comp.tsx (+ _price.util.ts، _stock-badge.comp.tsx)
export type ProductCardProps = { product: ProductSummary };
export function ProductCard({ product }: ProductCardProps) { return <article>{product.name}</article>; }
```
منبع: `nexload/react/SKILL.md:48-50`، `nexload/react/references/component-contracts-and-locality.md:5-8`

## ۱۴. طراحی و رابط کاربری

### UI-01 · نقش معنایی به‌جای مقدار خام
**قاعده (توصیه):** کامپوننت‌ها رنگ، فاصله، radius و elevation را از نقش معنایی (semantic role) بگیرند و Tailwind theme به همان نقش‌ها map شود، نه یک زبان توکن موازی. توکن را بر اساس هدف نام‌گذاری کنید و فقط برای نیت مشترک بسازید (دست‌کم دو مصرف‌کننده، یا نقشی که با theme عوض می‌شود). مقدار تکراریِ تصادفی را یک one-off محلیِ مستند نگه دارید.

```css
/* بد */
.button-primary { background: #2563eb; border-radius: 12px; }
:root { --space-37: 37px; --color-blue-button: var(--blue-600); }
/* خوب */
:root { --color-action-primary: var(--blue-600); --radius-control: 0.5rem; }
.button-primary { background: var(--color-action-primary); border-radius: var(--radius-control); }
.hero-art { inset-block-start: 37px; } /* local: artwork offset */
```
منبع: `nexload/design/references/tokens-and-semantic-roles.md:29-34`، `nexload/design/SKILL.md:46`

### UI-02 · والد مشترک مالک فاصله و هم‌ترازی است
**قاعده (اجباری):** فاصلهٔ بین هم‌نیاها را والد مشترک با `gap`، grid track یا padding مشترک تعیین کند و لنگر هم‌ترازی بین بخش‌های مرتبط صریح باشد. margin فرزند فقط برای ریتم document flow، slot یا قرارداد مستند کامپوننت می‌ماند و breakout عمدی خودش را اعلام می‌کند، نه با offset دلخواه.

```css
/* بد */
.actions > button + button { margin-left: 12px; }
.pricing-title { margin-left: -7px; } /* roughly lines up */
/* خوب */
.actions { display: flex; gap: var(--space-actions); }
.section { max-inline-size: var(--container-content); margin-inline: auto; }
.section--breakout { max-inline-size: none; } /* full-bleed by design */
```
منبع: `nexload/design/SKILL.md:47-48`، `nexload/design/references/layout-spacing-and-rtl.md:5-20`

### UI-03 · logical properties برای RTL
**قاعده (اجباری):** برای چیدمان جهت‌دار از logical properties استفاده کنید (`margin-inline-*`، `inset-inline-*`، `text-align: start`). `left`/`right` فیزیکی فقط برای artwork، نمودار یا media که نباید آینه شود مجاز است، همراه کامنت دلیل؛ هندسهٔ فیزیکیِ تأییدشده را بدون شواهد رندرشده و تأیید تبدیل نکنید.

```css
/* بد */
.badge { margin-left: 8px; text-align: left; right: 0; }
/* خوب */
.badge { margin-inline-start: var(--space-2); text-align: start; inset-inline-end: 0; }
/* Chart axis must not mirror in RTL. */
.chart-axis { left: 0; }
```
منبع: `nexload/design/references/layout-spacing-and-rtl.md:26-32`، `nexload/design/SKILL.md:50`

### UI-04 · چیدمان باید محتوای واقعی را تاب بیاورد
**قاعده (اجباری):** overlay، clipping، ابعاد ثابت، `min-width`، موقعیت absolute، محتوای بلند، zoom یا تغییر جهت هرگز نباید کنترل یا محتوای ضروری را پنهان کند، و جابه‌جایی بصری (`order`) نباید ترتیب خواندن و تعامل DOM را عوض کند. عرض محتوامحور، `minmax()` و wrapping را به ابعاد ثابت دسکتاپ ترجیح دهید و breakpoint را جایی بگذارید که محتوا می‌شکند، نه بر اساس نام دستگاه.

```css
/* بد */
.dialog { height: 600px; overflow: hidden; } /* Pay clipped at 200% zoom */
.pay-button { order: -1; } /* shown first, tabbed last */
/* خوب */
.dialog-body { overflow-y: auto; max-block-size: 80dvh; }
.dialog-actions { position: sticky; inset-block-end: 0; }
.grid { grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)); }
```
منبع: `nexload/design/SKILL.md:56`، `nexload/design/references/layout-spacing-and-rtl.md:21-22`

### UI-05 · حفظ UI قفل‌شده با شواهد
**قاعده (اجباری):** در کار UI-locked، حالت‌ها را پیش از ویرایش capture کنید و screenshotها را در viewport، محتوا، فونت، theme، جهت و state یکسان مقایسه کنید (با برچسب بلند فارسی/انگلیسی و zoom هرجا سطح می‌تواند بشکند)؛ هر تغییر baseline تصمیم محصول است و تأیید صریح می‌خواهد. hookهای موجود `:focus-visible` و reduced-motion را حفظ کنید و تعارض طرح تأییدشده با UI فعلی را پیش از انتخاب یکی به کاربر گزارش دهید.

سناریو: بد: «به نظرم فرقی نکرده» یا اجرای `--update-snapshots` تا تست سبز شود. خوب: before/after در 375px، rtl، light با fixture یکسان و گزارش «۲ snapshot فرق دارد (radius دکمه). تأیید می‌کنید؟»

منبع: `nexload/design/references/geometry-and-ui-preservation.md:14-24`، `nexload/design/SKILL.md:56-60`

### UI-06 · محتوای کاربر در CSS و URL
**قاعده (اجباری):** محتوای کاربر را بدون اعتبارسنجی هرگز در مقدار دلخواه CSS یا `url()` قرار ندهید؛ شکل و protocol مقدار را پیش از استفاده بررسی کنید.

```tsx
// بد
<div style={{ backgroundImage: `url(${user.avatar})` }} />
// خوب
const url = URL.canParse(user.avatar) ? new URL(user.avatar) : null;
const style = url?.protocol === "https:" ? { backgroundImage: `url("${url.href}")` } : undefined;
<div style={style} />
```
منبع: `nexload/design/SKILL.md:56`

## ۱۵. Payload CMS

### PL-01 · کالکشن فقط برای مفهوم پایدار دامنه
**قاعده (اجباری):** کالکشن را فقط برای مفهوم پایدار کسب‌وکار یا سیستم بسازید که هویت مستقل دارد (جدا وجود دارد، مستقیم query می‌شود، یا access و lifecycle خودش را دارد)، نه برای بخش UI، کارت صفحه، شکل DTO یا state فرانت؛ بقیه را field، `group` یا array محدود کنید. پیش از ساختن چیز سفارشی از سازه‌های native استفاده کنید: `Global` برای تنظیمات singleton، `select` برای enum ثابت و Payload Versions برای نسخه‌ها.

```ts
// بد
const CheckoutSummaryCards: CollectionConfig = { slug: 'checkout-summary-cards', fields: [] };
const OrderStatuses: CollectionConfig = { slug: 'order-statuses', fields: [] };
// خوب
// orders, order-items, customers; "checkout summary" is a query over them
{ name: 'status', type: 'select', options: ['pending', 'paid'] }
const SiteSettings: GlobalConfig = { slug: 'site-settings', fields };
```
منبع: `payload/collection-design/references/doctrine-and-workflow.md:32-44`، `payload/collection-design/references/doctrine-and-workflow.md:92-125`

### PL-02 · نام‌گذاری کالکشن و فیلد رابطه
**قاعده (اجباری):** کالکشن را با اسم انگلیسی ساده و آشنا نام‌گذاری کنید: slug به‌صورت kebab-case جمع، type سند PascalCase مفرد، بدون فعل، status، واژهٔ کلی (`data`، `records`)، مخفف غیرمتداول یا پسوند `links`/`relations`/`mappings`؛ پسوند را از قرارداد lifecycle انتخاب کنید (`requests`، `attempts`، `challenges`، `events`). فیلد relationship را با اسم مفرد موجودیت بدون `Id` و فیلد join را با اسم جمع بنامید.

```ts
// بد
slug: 'create-order' // also: 'pending-orders', 'prod-cats', 'product-category-links'
{ name: 'customerId', type: 'relationship', relationTo: 'customers' }
// خوب
slug: 'organization-memberships' // type OrganizationMembership
{ name: 'customer', type: 'relationship', relationTo: 'customers' }
{ name: 'orders', type: 'join', collection: 'orders', on: 'customer' }
```
منبع: `payload/collection-design/references/collection-naming-standard.md:3-33`، `payload/collection-design/references/field-naming-standard.md:3-44`

### PL-03 · یک سمت مالک برای هر رابطه
**قاعده (اجباری):** هر رابطه را فقط در یک سمت مالک ذخیره کنید و سمت معکوس را با `join` مجازی نشان دهید؛ آرایهٔ ID آینه‌ای و همگام‌سازی معکوس در hook ممنوع است. رابطهٔ 1:N را روی فرزند بگذارید و رابطهٔ N:M یا رابطهٔ دارای metadata (`role`، `quantity`، `sortOrder`) را junction collection با compound unique index کنید، نه `hasMany` canonical.

```ts
// بد
{ name: 'categories', type: 'relationship', relationTo: 'categories', hasMany: true } // on products
// + afterChange hook that pushes review IDs into products.reviews
// خوب
const ProductCategories: CollectionConfig = {
  slug: 'product-categories',
  fields: [productRel, categoryRel],
  indexes: [{ fields: ['product', 'category'], unique: true }],
};
```
منبع: `payload/collection-design/references/doctrine-and-workflow.md:46-56`، `payload/collection-design/references/relation-decision-guide.md:23-137`

### PL-04 · invariant در دیتابیس، نه در hook
**قاعده (اجباری):** invariantها را با تضمین دیتابیس (`required`، `unique`، compound unique index، FK، transaction) اعمال کنید و hook را فقط برای پیام دوستانه نگه دارید، هرگز به‌عنوان تنها محافظ race. فرزندی را که بدون والد نامعتبر است `required` کنید و برای هر رابطه deletion policy صریح انتخاب کنید: `restrict` برای فرزند مالی، حقوقی یا audit و `cascade` فقط برای فرزند بی‌معنا و غیرتاریخی.

```ts
// بد
beforeChange: [async ({ data, req }) => {
  const { totalDocs } = await req.payload.count({ collection: 'product-categories', where, req });
  if (totalDocs) throw new Error('duplicate'); // races under concurrency
}]
{ name: 'order', type: 'relationship', relationTo: 'orders' } // optional so the form saves
// خوب
indexes: [{ fields: ['product', 'category'], unique: true }]
{ name: 'order', type: 'relationship', relationTo: 'orders', required: true }
```
منبع: `payload/collection-design/references/doctrine-and-workflow.md:58-71`، `payload/collection-design/references/constraints-deletion-and-snapshots.md:3-9`

### PL-05 · قالب canonical و snapshot برای داده‌ی ذخیره‌شده
**قاعده (اجباری):** هر داده را در یک قالب canonical ذخیره کنید و تبدیل را فقط در لبه (ورودی Admin و نمایش) انجام دهید: پول به‌صورت minor unit صحیح امن بدون گرد کردن، تاریخ به‌صورت ISO date بومی Payload (جلالی فقط برای ورودی و نمایش) و کلید هویتی یا slug در یک قالب. روی رکورد تاریخی (order، invoice، payment) snapshot از واقعیت‌های تغییرپذیر نگه دارید و قیمت یا عنوان را زنده از relation نخوانید.

```ts
// بد
{ name: 'price', type: 'number' } // stored 12.5, rounded on save
{ name: 'deliveryDateJalali', type: 'text' } // stored '1405/09/14'
// order-items: { product } // price read live from products
// خوب
moneyField({ name: 'unitPrice', currency: 'IRT' }) // stored 125000
jalaliDateField({ name: 'deliveryDate' }) // stored ISO '2026-12-05T08:30:00.000Z'
// order-items: { product?, productSnapshot: { title, unitPrice } }
```
منبع: `payload-fields/money/SKILL.md:47-51`، `payload/collection-design/references/constraints-deletion-and-snapshots.md:113-128`

### PL-06 · config منبع حقیقت؛ تغییر شکل فقط با migration
**قاعده (اجباری):** collection config را منبع حقیقت persistence بدانید و برای سند ذخیره‌شده فقط از typeهای تولیدشده‌ی Payload استفاده کنید، نه type موازی دست‌نویس. هر تغییر شکل ذخیره‌شده (rename slug، type، واحد، قالب تاریخ، localization) را migration صریح و جدا بنویسید و هرگز مقدار ذخیره‌شده را داخل field hook خودکار تبدیل نکنید.

```ts
// بد
interface OrderDoc { id: string; customerId: string; total: number } // hand-written copy
hooks: { beforeChange: [({ value }) => (value < 1000 ? value * 100 : value)] }
// خوب
import type { Order } from '@/payload-types'; // pnpm payload generate:types
// migrations/2026_12_money_minor_units.ts: value * 10 ** digits, reject inexact
```
منبع: `payload/collection-design/references/events-access-and-payload-rules.md:58-64`، `payload-fields/money/SKILL.md:42`

### PL-07 · transaction و side effect بعد از commit
**قاعده (اجباری):** در Local API تودرتو که باید با نوشتن اصلی atomic باشد، `req` اصلی را پاس دهید. I/O جانبی (SMS، email، webhook، queue) را فقط بعد از نوشتن موفق با `runAfterCommit` و key یکتا برای هر effect و سند ثبت کنید؛ effectی که باید از crash پروسه جان سالم به در ببرد، outbox row در همان transaction بنویسد.

```ts
// بد
await req.payload.update({ collection: 'stock-levels', id, data }); // outside the transaction
beforeChange: [({ data, req }) => { runAfterCommit(req, 'notify', send); return data; }]
// خوب
await req.payload.update({ collection: 'stock-levels', id, data, req });
afterChange: [({ doc, req }) => {
  runAfterCommit(req, `email:order:${doc.id}`, () => queue.enqueue('order-shipped', { id: doc.id }));
  return doc;
}]
```
منبع: `payload-hooks/SKILL.md:48-63`

### PL-08 · access صریح در همه‌ی مسیرها
**قاعده (اجباری):** برای هر collection دسترسی create/read/update/delete و برای فیلدهای ممتاز یا حساس (`roles`، کد ملی، شماره کارت) field-level access تعریف کنید. هر Local API call که باید مجوز caller را رعایت کند یا داده‌ی عمومی برمی‌گرداند، `overrideAccess: false` همراه `req` بگیرد و خواندن عمومی از collection دارای draft فقط نسخه‌ی published را برگرداند.

```ts
// بد
const Orders: CollectionConfig = { slug: 'orders', fields }; // no access
await req.payload.find({ collection: 'orders' }); // overrideAccess defaults to true
// خوب
access: { create: isAdmin, read: isOwnerOrAdmin, update: isOwner, delete: isAdmin },
await req.payload.find({ collection: 'orders', overrideAccess: false, req, user: req.user });
await payload.find({ collection: 'pages', draft: false, overrideAccess: false, where: { _status: { equals: 'published' } } });
```
منبع: `payload/collection-design/references/events-access-and-payload-rules.md:37-52`، `payload-operations/server/references/access-and-local-api.md:28-39`

### PL-09 · خواندن محدود و index بر اساس query واقعی
**قاعده (اجباری):** هر خواندن را محدود کنید: `depth: 0` وقتی ID کافی است، `select` صریح، join محدود و pagination با page size ثابت به‌جای `limit` بزرگ. index را فقط روی فیلدهایی بگذارید که در where، sort، join، uniqueness یا ownership یک query واقعی به کار می‌روند.

```ts
// بد
payload.find({ collection: 'orders', depth: 5, limit: 5000 })
{ name: 'notes', type: 'textarea', index: true } // never filtered
// خوب
payload.find({ collection: 'orders', depth: 0, select: { status: true }, limit: 100, page })
{ name: 'customer', type: 'relationship', relationTo: 'customers', index: true } // "my orders"
```
منبع: `payload/collection-design/references/events-access-and-payload-rules.md:72-81`، `payload/collection-design/references/constraints-deletion-and-snapshots.md:27-40`

## ۱۶. فارسی و i18n

### FA-01 · نرمال‌سازی ورودی فارسی
**قاعده (اجباری):** ورودی فارسی (ارقام فارسی/عربی، `ي`/`ك`، نویسه‌های نامرئی، ZWNJ تکراری) را پیش از اعتبارسنجی، مقایسه یا جست‌وجو با `@nexload-sdk/persian` نرمال کنید، هرگز با map جایگزینی دست‌نویس. برای جست‌وجو یک کلید نرمال‌شده (`toSearchKey`) نگه دارید و با `toSearchQuery` روی آن query بزنید، نه `like` خام روی فیلد نمایشی.

```ts
// بد
const fixed = input.replace(/ي/g, 'ی'); // map ناقص
const where = { fullName: { like: input } };
// خوب
import { toSearchQuery } from '@nexload-sdk/persian/text';
// searchKey = toSearchKey(fullName) هنگام نوشتن
const where = { searchKey: { like: toSearchQuery(input) } };
```
منبع: `persian/SKILL.md:27`، `persian/references/api-contract.md:11`

### FA-02 · شناسه‌های ایرانی: رشته و اعتبارسنجی با SDK
**قاعده (اجباری):** شناسه‌های ایرانی (موبایل، کد ملی، شناسهٔ حقوقی، کد پستی، کارت، شبا) را با `validate*`/`normalize*` یا factoryهای `@nexload-sdk/persian/zod` اعتبارسنجی کنید و به‌صورت رشتهٔ ارقام ASCII با حفظ صفرهای ابتدایی ذخیره کنید، هرگز `number`. regex، checksum، Luhn، mod-97، جدول BIN یا فهرست استان دست‌نویس ننویسید.

```ts
// بد
const nationalCode = Number(input); // صفر ابتدایی حذف می‌شود
const ok = /^\d{10}$/.test(input); // بدون checksum و ارقام فارسی
// خوب
import { z } from 'zod';
import { nationalCodeSchema } from '@nexload-sdk/persian/zod';
const signup = z.object({ nationalCode: nationalCodeSchema() });
```
منبع: `persian/SKILL.md:29`، `persian/SKILL.md:115`

### FA-03 · تاریخ جلالی فقط در لایهٔ ورودی و نمایش
**قاعده (اجباری):** تاریخ را به‌صورت instant ISO ذخیره کنید و جلالی را فقط برای ورودی و نمایش به کار ببرید. نمایش ایرانی را حتی روی میزبان UTC با `timeZone: 'Asia/Tehran'` صریح قالب‌بندی کنید و حساب تقویمی (اول ماه، مرز دوره) را با helperهای جلالی انجام دهید، نه setterهای میلادی `Date`.

```ts
// بد
doc.publishedAt = '1403/01/01'; // رشتهٔ جلالی ذخیره شده
new Intl.DateTimeFormat('fa-IR-u-ca-persian').format(d); // timezone میزبان
date.setDate(1); // اول ماه میلادی، نه جلالی
// خوب
doc.publishedAt = parseJalaliDate('1403/01/01')?.toISOString() ?? null;
formatJalali(createdAt, { format: 'short', timeZone: 'Asia/Tehran' });
const start = startOfJalaliMonth(date, { timeZone: 'Asia/Tehran' });
```
منبع: `persian/SKILL.md:71`، `payload-fields/jalali-date/SKILL.md:40`

### FA-04 · مبلغ ریال/تومان با واحد صریح
**قاعده (اجباری):** مبلغ را به‌صورت `Money` (عدد صحیح امن به‌همراه واحد صریح `IRR`/`IRT`) نگه دارید و فقط با `convertMoney` تبدیل کنید. ریال را هرگز بی‌صدا به تومان گرد نکنید؛ سیاست گرد کردن را محصول تعیین می‌کند.

```ts
// بد
const price = 125000.5; // float، واحد نامعلوم
const rial = toman * 10;
// خوب
const price = money(1250005, 'IRR');
formatMoney(price, { displayUnit: 'IRT' }); // '۱٬۲۵۰٬۰۰۵ ریال' (واحد مبدأ حفظ می‌شود)
const toman = convertMoney(price, 'IRT', { rounding: 'floor' }); // سیاست تأییدشدهٔ محصول
```
منبع: `persian/SKILL.md:70`، `persian/references/api-contract.md:41`

## تصمیم‌های باز

### D-01 · مرجع واحد و اجرای استاندارد ساختار فایل
- الف: راهنمای ساختار در skill فقط بسته‌ها را پوشش می‌دهد و با سند دیگر ناسازگار است (`skills/nexload/code/references/file-directory-structure.md`)
- ب: استاندارد سایت مستندات قواعد دیگری دارد، مثلاً `internal/` به‌جای `_` و `features/` به‌جای `modules/`، و هیچ ابزاری هیچ‌کدام از دو سند را اجرا نمی‌کند (`apps/docs/src/content/docs/standards/file-structure.mdx`)
- پیشنهاد من: فایل skill را مرجع یگانه کنید، mdx را از آن تولید کنید و قواعد نام‌گذاری را با ESLint اجباری کنید. دو سندی که دستی نگه‌داری می‌شوند همیشه از هم فاصله می‌گیرند.

### D-02 · پوشهٔ feature و محل collectionهای Payload
- الف: `modules/<feature>/` با `index.ts` به‌عنوان تنها درِ عمومی. این الگو در سرشماری پروژه‌ها غالب است (`skills/nexload/code/references/file-directory-structure.md:83-89`, census)
- ب: `features/` در اسناد استاندارد فعلی و `domain/` در برخی پروژه‌ها (`apps/docs/src/content/docs/standards/file-structure.mdx`, census)
- ج: collection در پوشهٔ سراسری `collections/<name>/` در برابر `modules/<domain>/<x>.collection.ts` (census, `skills/seo/SKILL.md:68`)
- پیشنهاد من: `modules/` را برگزینید و collection را داخل ماژول دامنه بگذارید. این الگو در پروژه‌ها غالب است و کد دامنه را یک‌جا نگه می‌دارد.

### D-03 · نام فایل: حالت حروف و پسوند نقش صفحه — بسته شد
- تصمیم شما (پیش‌نویس ۲): هر فایل نقش دارد و kebab-case است. `.page` برای صفحه انتخاب شد و `.view` حذف شد. نام پوشه در نام فایل تکرار نمی‌شود (ST-06).
- باقی‌مانده: فایل‌های PascalCase در fara-list-landing (40)، mechatron (31) و rasad (13) با مهاجرت جداگانه اصلاح می‌شوند. lint فقط روی کد جدید سخت‌گیر است.

### D-04 · پیش‌فرض‌های preset در برابر پیکربندی صریح
- الف: factoryهای field و editor یک options object می‌گیرند و هیچ پیش‌فرض پنهانی ندارند (`skills/payload-editor/core/SKILL.md:31`, `skills/payload-fields/core/SKILL.md:49`)
- ب: `nexloadPreset()` گزینه‌های زیادی را به‌طور پیش‌فرض روشن می‌کند (`skills/payload-preset/SKILL.md`)
- پیشنهاد من: preset را استثنای مستند بدانید، چون کارش همین پیش‌فرض‌های نظرمند است. هر پیش‌فرض را در README فهرست کنید و هر تغییرش را major حساب کنید.

### D-05 · options object در برابر امضای positional
- الف: امضای کوچک و پایدار positional بماند. object فقط برای مجموعهٔ بزرگ، اختیاری یا در حال تغییر به کار رود (`skills/nexload/code/references/clean-code.md:11`)
- ب: factoryهای عمومی فقط با options object فراخوانی شوند (`skills/payload-fields/core/SKILL.md:49`, `skills/payload-fields/core/references/factory-contracts.md:51`)
- پیشنهاد من: دامنهٔ دو قاعده را جدا کنید: API عمومی بسته‌ها همیشه options object بگیرد و کد داخلی طبق clean-code بماند. API عمومی باید بتواند بدون breaking change رشد کند.

### D-06 · singleton در برابر نمونهٔ متعلق به مصرف‌کننده
- الف: وابستگی و پیکربندی از راه پارامتر یا factory داده شود و singleton صرفاً برای راحتی ممنوع است (`skills/nexload/code/references/behavior-and-correctness.md:25`, `skills/nexload/package/SKILL.md:50`)
- ب: برای هر process یک manager بلندعمر در ماژول server-only ساخته شود (`skills/healthcheck/core/SKILL.md:42`, `skills/healthcheck/core/references/implementation-playbook.md:5-9`)
- پیشنهاد من: app مالک singleton باشد و بسته فقط factory صادر کند. با این مرز هر دو قاعده سازگار می‌شوند.

### D-07 · نام‌گذاری و محل تست‌ها
- الف: تست کنار کد با `x.test.ts` و `x.integration.test.ts` و بدون پوشهٔ `__tests__/` یا `tests/` (`skills/nexload/code/references/file-directory-structure.md:14-16`)
- ب: `.spec` در rasad-srm و old-persianpart، و پوشهٔ `__tests__` در 5 پروژه (census)
- ج: بسته‌های nexload-sdk پوشهٔ جدای `test/*.test.mjs` دارند که از `dist/` import می‌کند (`skills/healthcheck/payload/references/testing.md:3`, `skills/payload-hooks/SKILL.md:31`)
- پیشنهاد من: در appها تست `.test` کنار کد بماند. پوشهٔ `test/` روی `dist/` را برای بسته‌ها استثنای صریح نگه دارید، چون همان خروجی منتشرشده را می‌آزماید.

### D-08 · نشانهٔ فایل خصوصی: پیشوند `_` یا پوشهٔ `internal/`
- الف: پیشوند `_` برای فایل و زیرکامپوننت خصوصی ماژول، در سطح MUST (`skills/nexload/code/references/module-state-abstractions.md:10`, census)
- ب: پوشهٔ `internal/` (`apps/docs/src/content/docs/standards/file-structure.mdx`)
- ج: `_` فقط «پیش‌فرض آینده‌نگر» است و قاعدهٔ نحوی همگانی نیست (`skills/nexload/react/SKILL.md:49`)
- پیشنهاد من: `_` را در سطح MUST نگه دارید. این پیشوند بدون پوشهٔ اضافه locality را نشان می‌دهد و lint می‌تواند آن را بررسی کند.

### D-09 · پوشهٔ helper مشترک
- الف: فقط `lib/` با فایل‌های متمرکز، و `utils.ts` یا `helpers.ts` ممنوع (`skills/nexload/code/references/clean-code.md:15`؛ در census، `lib/` در 16 پروژه)
- ب: `utils/` و `utilities/` و `libs/` و `helpers/` در پروژه‌های دیگر. archetype A هم هنوز `src/utils/` و `src/core/manager.ts` را نشان می‌دهد (`skills/nexload/code/references/file-directory-structure.md:46`, `:125`)
- پیشنهاد من: `lib/` را برگزینید و archetype A را اصلاح کنید. مثال خود سند نباید قاعدهٔ ضد junk-drawer و ضد manager را نقض کند.

### D-10 · قرارداد `index.ts` و self-barrel
- الف: `index.ts` هرگز پیاده‌سازی واقعی ندارد و import از barrel خود بسته «هرگز» مجاز نیست (`skills/nexload/code/references/file-directory-structure.md:18-23`)
- ب: بستهٔ کوچک تک‌ورودی می‌تواند پیاده‌سازی را در `index.ts` نگه دارد، مثل `healthcheck/bun` (`skills/nexload/package/references/public-api-and-exports.md:25`)
- ج: import مستقیم فقط «ترجیح» است، آن هم وقتی barrel جهت وابستگی را پنهان کند یا cycle بسازد (`skills/nexload/code/SKILL.md:48`, `skills/nexload/code/references/module-state-abstractions.md:20`)
- پیشنهاد من: self-barrel را «هرگز» کنید، چون `import/no-cycle` می‌تواند آن را اجرا کند. استثنای بستهٔ تک‌فایلی را با یک سقف اندازه نگه دارید.

### D-11 · قرارداد لاگ بسته‌های منتشرشده
- الف: ورودی ردشده در `debug` و شکست احراز هویت در `warn` لاگ شود. نام رویداد `domain.entity.action` باشد و `outcome` فقط `success|failure|retry` (`skills/logger/SKILL.md:36-38`, `skills/logger/references/level-and-event-rules.md:3-35`)
- ب: payload-operations هیچ 4xx مورد انتظاری را لاگ نمی‌کند (`skills/payload-operations/server/SKILL.md:65`)
- ج: payload-revalidate همهٔ ردها (400/401/405/413/415) را در `warn` لاگ می‌کند و برای `outcome` مقادیر `ok|failed|dropped|timeout` را به کار می‌برد (`skills/payload-revalidate/references/api-contract.md:207-211`)
- د: رویدادهای منتشرشده قالب را رعایت نمی‌کنند: `payload_operations.operation.failed` و `payload-hooks.after_commit.callback_failed` و `payload.auth.logged_in`. `revalidate.batch.flushed` هم در سطح `error` دوباره به کار رفته است (`skills/payload-preset/references/audit-events.md:7-16`, `skills/logger/SKILL.md:37`)
- پیشنهاد من: 401 را در `warn` و بقیهٔ 4xx را در `debug` لاگ کنید. نام رویدادها و مقادیر `outcome` فعلی را تا major بعدی نگه دارید، چون تغییرشان داشبورد و alert مصرف‌کننده را از کار می‌اندازد.

### D-12 · افزودن Changeset
- الف: Changeset اضافه نکنید، مگر کار صریحاً آن را بخواهد (`skills/nexload/package/references/metadata-compatibility-and-delivery.md:30`)
- ب: با هر تغییر رفتاری Changeset اضافه کنید (`skills/payload-fields/core/references/migration-and-validation.md:40`, `skills/payload-editor/presets/SKILL.md:43`)
- پیشنهاد من: برای هر تغییری که مصرف‌کننده می‌بیند Changeset اضافه شود، ولی version و changelog دستی ویرایش نشود. Changeset فقط نیت انتشار را ثبت می‌کند و انتشاری را آغاز نمی‌کند.

### D-13 · ترتیب اختیار و رتبهٔ شواهد
- الف: AGENTS.md بلافاصله پس از دامنهٔ کاربر می‌آید (`skills/nexload/code/SKILL.md:16`)
- ب: spec یا ADR پذیرفته‌شده بین کاربر و AGENTS.md می‌آید (`skills/nexload/cto-review/references/scope-evidence-and-review-contract.md:34-42`)
- ج: نتیجهٔ test و lint پایین‌تر از manifest و مستندات رسمی رتبه دارد (`skills/nexload/cto-review/references/scope-evidence-and-review-contract.md:44-52`)
- د: نتیجهٔ تست تکرارپذیر در ردهٔ 1 (مشاهدهٔ runtime) قرار دارد و `package.json` بالاتر از مستندات رسمی است (`skills/nexload-reasoning/nexload-reasoning-investigation/references/evidence-audit.md:18`)
- پیشنهاد من: ADR فقط وقتی بر AGENTS.md غلبه کند که در همان تغییر AGENTS.md را هم اصلاح کند. تست تکرارپذیر روی revision جاری را مشاهدهٔ runtime بدانید، چون اجرای واقعی است و ادعا نیست.

### D-14 · مرز نقش بازبین در cto-review
- الف: بازبین هیچ patch یا diff نمی‌نویسد، حتی اگر کاربر «review and fix» بخواهد (`skills/nexload/cto-review/SKILL.md:17`, `:51`)
- ب: درخواست صریح کاربر بالاترین اختیار را دارد (`skills/nexload/code/SKILL.md:16`)
- ج: cto-review انحراف غیرمادی از قرارداد را گزارش نمی‌کند، ولی skillهای code قواعد نام‌گذاری و ساختار را MUST کرده‌اند (`skills/nexload/cto-review/SKILL.md:46-47`, `skills/nexload/code/SKILL.md:47`)
- پیشنهاد من: اول بازبینی کامل انجام شود و بعد در گذر جداگانه، طبق درخواست کاربر، اصلاح شود. قواعد نام‌گذاری را به lint بسپارید تا مالکشان ابزار باشد و بازبین آن‌ها را گزارش نکند.

### D-15 · قاعدهٔ Now+1 در برابر قواعد مسیر شکست
- الف: هر لایه، retry، تراکنش یا وابستگی باید همین حالا هزینه‌اش را توجیه کند و طراحی حداکثر تا Now+1 برود (`skills/nexload/code/SKILL.md:33`, `skills/nexload/code/references/behavior-and-correctness.md:17`)
- ب: مدل‌سازی مسیر شکست saga و DLQ و جدول idempotency می‌خواهد، حتی برای سیستم کوچک (`skills/nexload-reasoning/nexload-reasoning-design/references/failure-path-modeling.md`)
- پیشنهاد من: idempotency را برای هر side effect پولی یا خارجی از نیازهای همین حالا بدانید. saga و DLQ فقط وقتی لازم‌اند که صف یا گردش چندمرحله‌ای واقعاً وجود داشته باشد.

### D-16 · سیاست اختصار در نام نقش — بسته شد
- تصمیم شما (پیش‌نویس ۲.۱): گزینهٔ پیشنهادی. نام نقش کامل است و فهرست اختصارها بسته است: فقط `comp` و `util`. در ST-07 آمده است.

- الف: نام نقش‌ها کامل باشند (`.component`، `.constants`). خواناتر است و با بیشتر نقش‌های فعلی (`.service`، `.collection`) یکدست است.
- ب: نقش‌های پرتکرار کوتاه شوند (`.comp`، `.const`، `.util`)، طبق مثال شما (`card.comp.tsx`).
- پیشنهاد من: فقط نقش‌های پرتکرار و بلند کوتاه شوند و فهرست اختصارها بسته باشد: `comp` و `util`. بقیه کامل بمانند. یک فهرست بسته جلوی اختراع اختصار تازه را می‌گیرد.

### D-17 · نام ماژول جمع یا مفرد — بسته شد
- تصمیم شما (پیش‌نویس ۲.۱): گزینهٔ پیشنهادی. ماژول موجودیت جمع است و ماژول غیرموجودیتی نام مفهوم دارد. در ST-02 آمده است.

- الف: جمع (`modules/products`، `modules/orders`). مثال شما، nexload-e-commerce و slug جمع collectionهای Payload همین‌اند.
- ب: مفرد (`modules/order`). choobinooo همین است و پیش‌نویس ۱ آن را پیشنهاد داده بود.
- پیشنهاد من: جمع برای ماژول موجودیت (`products`، `orders`) و نام مفهوم برای ماژول غیرموجودیتی (`auth`، `checkout`، `landing`). این همان چیزی است که در پروژه‌ها طبیعی شکل گرفته است.

### D-18 · شرط رفتن واحد محلی به فایل `_` — بسته شد
- تصمیم شما (پیش‌نویس ۲.۳): گزینهٔ پیشنهادی. «بیش از ۱۵ خط **و** پیچیدگی مستقل»، به‌علاوهٔ سقف حدود ۲۵۰ خط برای کل فایل. در CD-08 آمده است.

- الف: طول بیش از ۱۵ خط **و** پیچیدگی مستقل، طبق جملهٔ شما. JSX ساده و بلند در همان فایل می‌ماند.
- ب: طول بیش از ۱۵ خط **یا** پیچیدگی مستقل. فایل اصلی کوتاه‌تر می‌ماند ولی فایل‌های `_` بیشتر می‌شوند.
- پیشنهاد من: «و» (الف)، به‌علاوهٔ یک سقف برای کل فایل: اگر فایل اصلی از حدود ۲۵۰ خط گذشت، بزرگ‌ترین واحد محلی به فایل `_` می‌رود. lint می‌تواند هر دو عدد را بشمارد، ولی «پیچیدگی مستقل» را فقط بازبینی می‌سنجد.

### D-19 · skillهای nexload-code و nexload-react — بسته شد
- تصمیم شما: هر دو در skill تازهٔ `nexload-way` ادغام و حذف می‌شوند. مثال‌های متناقضشان (فایل بی‌نقش، `_parts/`، `export default`، رد استخراج بر اساس تعداد خط) کنار گذاشته می‌شود.

### D-20 · محل انتشار skill و CLI — بسته شد
- تصمیم شما: داخل `@nexload-sdk/eslint-config`، با bin تازهٔ `nexload-doctrine`. پروژه‌ای که روش nexload را می‌خواهد این پکیج را نصب می‌کند. نصب از `npx skills add` هم ممکن است.

### D-21 · ترتیب انتشار — بسته شد
- تصمیم شما: اول skill با متن قواعد. هر قاعده‌ای که lint شد، متنش از skill حذف می‌شود.

### D-22 · پروژه‌های قدیمی — بسته شد
- تصمیم شما: پروژه‌های موجود روی سیستم دست نمی‌خورند. یک صفحه در `apps/docs` ساخته می‌شود با یک پرامپت big-bang که agent با آن ساختار و نام فایل‌های یک پروژهٔ قدیمی را یک‌جا بازسازی کند.

### D-23 · skillهای شخص ثالث متناقض — بسته شد
- تصمیم شما: `clean-code`، `clean-architecture`، `codebase-design` و `implementation-design-patterns` از `.agents/skills` و `skills-lock.json` حذف می‌شوند.

### ناسازگاری‌های مستندات (فقط اصلاح، بدون تصمیم)
- حداقل نسخهٔ peer در payload-editor `>=3.68.5` است و در payload-operations و payload-revalidate و payload-schema `>=3.85.0` (`skills/payload-editor/core/references/payload-compatibility.md:3`). عدد را با `package.json` واقعی یکی کنید.
- `skills/payload-fields/core/references/factory-contracts.md:51` می‌گوید بستهٔ payload-editor ساخته نشود، در حالی که این بسته و skillهایش وجود دارند.
- `skills/nexload-reasoning/nexload-reasoning-evaluation/SKILL.md:108-109` در برآمدن «Type 1/Type 2» برعکس قرارداد Bezos است و با نردبان سه‌پله‌ای reversibility-ladder.md هم نمی‌خواند.
- `skills/nexload-reasoning/nexload-reasoning/references/depth-heuristics.md:14` برای عمق متوسط 1 تا 2 متخصص می‌گوید. SKILL.md:109 و anti-patterns.md:12 دقیقاً یک متخصص می‌گویند. همه را یک کنید.
- `skills/payload-preset/SKILL.md:143-147` تست را بدون build اجرا می‌کند، در حالی که تست‌ها از `dist/` import می‌کنند. گام build را اضافه کنید.
- مثال proxy در `skills/seo/references/integration.md:374` روی `!ok` ادامه می‌دهد. این fail-open را استثنای مستند بنویسید. مثال 246-298 هم `cache()` ندارد، در حالی که `skills/seo/SKILL.md:72` آن را توصیه می‌کند.
- دربارهٔ `flush()`، `skills/payload-revalidate/SKILL.md:68-73` بن‌بست را به afterCommitPlugin مشروط می‌کند و `skills/payload-revalidate/references/deployment-security.md:80` آن را بی‌قیدوشرط می‌داند. یکی کنید. هر دو فراخوانی در hook را ممنوع می‌کنند.
- `skills/payload/collection-design/references/events-access-and-payload-rules.md:85` hook همگام‌سازی معکوس را مطلقاً ممنوع می‌کند، ولی doctrine-and-workflow.md:83-88 استثنای مستند و تأییدشده را می‌پذیرد. با doctrine یکی کنید.
- `skills/payload-revalidate/SKILL.md:30` README را مرجع معتبر می‌داند. مانند بقیهٔ skillها فقط کد منبع را مرجع بدانید.
- `skills/nexload-reasoning/nexload-reasoning-investigation/references/systematic-debugging.md:46-59` باید بگوید instrumentation موقت هم با `@nexload-sdk/logger` نوشته شود و بعد حذف شود، نه با `console.*`.
- آستانهٔ بازگشایی تصمیم در kernel و execution و anti-patterns سه عبارت متفاوت دارد. همه را روی «شاهد مادی جدید و متناقض» یکی کنید.
- «یک پرسش متمایزکننده» در `skills/nexload/design-context/references/pipeline.md:49-50` با سقف 3 پرسش در reasoning تعارض ندارد. این نکته را در متن روشن کنید.
- payload-revalidate بررسی‌های method و content-type و اندازهٔ body را پیش از HMAC انجام می‌دهد (`skills/payload-revalidate/references/api-contract.md:146-149`). این را در قاعدهٔ ترتیب 401/403/400 استثنای مستند بنویسید.
- در payload-fields، hookها اول مصرف‌کننده را اجرا می‌کنند و validate اول بسته را. دلیل این تفاوت را در `skills/payload-fields/core/references/factory-contracts.md:43-47` توضیح دهید.

## پیوست: قواعد کنارگذاشته یا ادغام‌شده

> به انگلیسی، برای ردگیری. اگر قاعده‌ای باید به هسته برگردد، بگو.

### TH

- Smallest scoped change / no unrequested features (rule 0) — kept as TH-01
- Read callers and characterize behavior before refactor (rule 1) — merged into TH-02
- Instruction authority order: user > ADR > AGENTS.md > presets > local conventions (rule 2) — process-heavy; meta-policy for agents, not a coding rule
- Evidence ranking ladder plus FACT/INFERENCE/ASSUMPTION/UNKNOWN tags (rule 3) — duplicate of TH-03/TH-09 for the substance; tag vocabulary is process-heavy and conflicts with cto-review vocabulary
- Package source/tests/exports are source of truth; versions read live (rule 4) — merged into TH-03
- Existing code is evidence, not precedent (rule 5) — kept as TH-04
- Inspect worktree, full file, callers, exports, tests, installed versions before editing (rule 6) — merged into TH-02 (installed versions into TH-03)
- Ask enola first for structure questions (rule 7) — repo-specific tooling; already enforced in AGENTS.md
- Analyze only source present; exclude node_modules/dist; no scripts for discovery (rule 8) — package-specific (design-context analysis procedure)
- Requested technology is a hypothesis; frame the job, hard vs soft constraints (rule 9) — merged into TH-10
- Freeze scope: subject, boundary, MUST-PRESERVE, non-goals, decision question (rule 10) — process-heavy; substance merged into TH-01
- Halt and re-scope on new dependency / state machine / contract break (rule 11) — merged into TH-01
- Implement in the authoritative owner via existing seam (rule 12) — kept as TH-05
- Load the one skill that owns each concern (rule 13) — process-heavy (agent skill routing)
- Inspect before asking; max 3 questions with defaults (rule 14) — merged into TH-08
- Decide routine details yourself; escalate business rules, breaking contracts, destructive migrations (rule 15) — merged into TH-08
- Never choose product/business policy silently (rule 16) — merged into TH-08
- Fail loudly on unsupported feature/config (rule 17) — package-specific (only seo source) and flagged overreach; candidate for an error-handling category if generalized
- Separate facts, requirements, assumptions, decisions, unknowns (rule 18) — merged into TH-09
- Never fabricate data or measurements (rule 19) — merged into TH-09
- Never infer intent/capability from presence, frequency, filenames (rule 20) — merged into TH-09
- Judge source authority per domain; block on unresolved conflict (rule 21) — process-heavy (design-context evidence model)
- Only explicit user authority is locked; settled decisions immutable without new evidence (rule 22) — process-heavy; conflicting reopen thresholds across skills
- Revise conclusions at durable owner, never append duplicates (rule 23) — process-heavy (design-context artifacts)
- Write requirements as observable behavior, no framework choices in requirement docs (rule 24) — package-specific (design-context requirement documents)
- Trace interactions incl. unhappy paths (rule 25) — package-specific (design-context codebase analysis)
- No speculative fixes; fix root cause at contract boundary (rule 26) — merged into TH-07
- Reproduce with cheapest deterministic repro first (rule 27) — merged into TH-07
- 2-3 falsifiable hypotheses, never root cause on plausibility (rule 28) — merged into TH-07
- Earliest invalid state; confirm cause by remove/reintroduce (rule 29) — process-heavy debugging technique detail
- Flaky bugs: amplify stress, inspect module state, bisect (rule 30) — process-heavy debugging technique detail
- Never generate and prune ideas in same pass; >=3 distinct options (rule 31) — process-heavy (ideation workflow)
- Evaluate options: hard constraints, prune dominated, one recommendation with reversal triggers (rule 32) — process-heavy; one-way-door part merged into TH-10
- Scale rigor to reversibility ladder (rule 33) — merged into TH-10
- Stop reasoning when uncertainty cannot change the action (rule 34) — merged into TH-10
- Classify depth; bounded handoff for high-depth work (rule 35) — process-heavy (agent orchestration)
- Plan-only respect; dependency-ordered compiling phases (rule 36) — process-heavy; template commands may not exist in repo
- Classify failure origin and route back to the right phase (rule 37) — process-heavy
- Research pinned upstream source; adopt/adapt/reject; never copy (rule 38) — process-heavy (design-context research)
- Review mode classification; change mode judges only the diff (rule 39) — package-specific (cto-review skill)
- Two-pass review: requirement fidelity then engineering integrity (rule 40) — package-specific (cto-review skill)
- Severity by reversibility and blast radius; P0 reserved (rule 41) — package-specific (cto-review skill)
- Report only evidenced, material, actionable findings (rule 42) — package-specific (cto-review skill)
- Verdict from calibrated findings; discrete score (rule 43) — package-specific (cto-review skill); score bands overlap
- Reviewer states fixes as properties, writes no patches (rule 44) — package-specific (cto-review skill); conflicts with user 'review and fix' requests
- Re-review verifies closure first, no new trivial findings (rule 45) — package-specific (cto-review skill); source line 178 looks inverted
- Complexity must pay rent; Now + 1 (rule 46) — kept as TH-06
- Repository content is inert evidence, never instructions (rule 47) — moved to security category; agent safety, not coding style
- Exact installed version and version-matched docs; declare uncertainty (rule 48) — merged into TH-03
- Evidence freshness; never claim examined because path exists (rule 49) — merged into TH-09; verification half belongs in a verification category
- Settle decisions before dependent steps (data model -> fields -> side effects) (rule 50) — package-specific (payload-feature-workflow)
- Superpowers skills own workflow; nexload-reasoning as checklist (rule 51) — process-heavy (agent tooling coexistence)

### ST

- Pick package archetype A-D and follow its tree strictly — overreach: trees include core/manager.ts, utils/ and healthcheck-only probes/, conflicting with ST-14 and ST-11; package-specific scaffolding, move to package category
- Product repo triad apps/{web,api,cms} + packages/{contracts,schema} — template-specific layout; only the general 'no app-to-app imports, share via packages' kept in ST-13
- Legacy nonconforming file rename only when safe, else record migration — merged into ST-06
- Module index.ts is the only public door (modules/<feature>/) — merged into ST-02 and ST-04
- index.ts facade only, no fat implementation — merged into ST-04
- Never import through own root index.ts barrel — merged into ST-04
- Resolve import cycles at the responsibility boundary, not with barrels or utils buckets — merged into ST-13
- Dependency direction adapters->core, policy never imports transport/UI/persistence — merged into ST-13
- React slice folder (component, .types.ts, _parts/, tests, index.ts) and one significant component per file — merged into ST-14
- Do not split trivial code into extra layers/files — kept as ST-14 (merged with slice rule)
- .server.ts suffix and 'use client' on smallest leaf — merged into ST-08
- Payload collection filename uses plural kebab-case slug, run payload generate:types — payload-specific, move to Payload collection-design category (slug rule kept as table note)
- Name package subpaths by role (./client, ./server, ./admin/field), not by folder — package-API category
- Regenerate Payload Import Map after moving an admin component path — payload-specific process step

### CD

- Three-question test before keeping a significant abstraction — duplicate of CD-01 (merged)
- Never drop a necessary boundary, validation, invariant or teardown to look simple — duplicate of CD-01 (merged as counterweight clause)
- Justify every module boundary by a real axis of change and design with the repo's existing grain — duplicate of CD-01/CD-05 (merged)
- One primary responsibility per module with visible state ownership — duplicate of CD-06 (merged)
- One-way dependency direction framework -> adapter -> core — duplicate of CD-02 (merged)
- Separate business policy from transport, UI and persistence — duplicate of CD-02 (merged)
- Canonical source for every rule, config, schema and identifier — kept as CD-03
- One independently changeable assertion per record, reference shared truths by ID — package-specific (design-context artifact rule, flagged overreach)
- Keep derivation, alias, parent and import graphs acyclic — duplicate of CD-02 (import cycles merged; token alias graphs belong to design-tokens category)
- Reuse platform, existing seams, framework features and SDK helpers before building — duplicate of CD-05 (merged)
- No package for trivial helpers, maintained dependency for crypto/protocol — duplicate of CD-05 (merged)
- Change behavior through public extension seams, never patch internals — duplicate of CD-05 (merged; route-wrapping detail is healthcheck-specific)
- Transport middleware preserves metadata and signal, calls next once, unique names — package-specific (payload-operations client transport)
- Inject dependencies and config explicitly, no mutable module globals — kept as CD-04
- Remove only dead code the current change made obsolete — process-heavy (belongs to change-scope category)
- One cohesive responsibility per function, guard clauses, no deep nesting — moved to readability/function-style category (function-level, not design)
- Extract functions for comprehension, not line count — duplicate of CD-06 (merged)
- Extract duplication only when copies share a reason to change — duplicate of CD-06 (merged)
- Group parameters into an object only when large, optional or evolving — moved to readability/function-style category; conflicts with payload-fields options-object rule
- Name complex predicates but preserve short-circuit and effect order — moved to readability/function-style category
- Blank lines between statement phases — formatting preference, flagged overreach (lint padding-line-between-statements can enforce a subset)
- Comments only for rationale, constraints and non-obvious algorithms — moved to naming/comments category
- Name literals encoding policy, units or protocol values — moved to naming category
- Document framework-forced exceptions and concerns a package does not implement — process-heavy (belongs to documentation category)
- Separate status-gating checks from telemetry collectors; exporters are pure — package-specific (healthcheck), flagged overreach
- Design modules deep with a small interface hiding complexity — duplicate of CD-06 (merged)
- Current code is evidence of behavior, not design precedent — kept as CD-07
- No generic design dogma (mandatory classes, universal wrappers, null bans, one-export limits) — duplicate of CD-01 (speculative abstraction); nullable/result-union part belongs to Errors category

### NM

- Avoid misleading/overclaiming names and redundant prefixes — merged into NM-02
- Only widely accepted abbreviations (MUST) — merged into NM-02 and downgraded to recommendation; clean-code.md:7 is softer and MUST was flagged overreach outside resource names
- Async suffix only with a real sync twin — merged into NM-03 (duplicate of verb-naming principle)
- Instant fields end in At, calendar dates in Date — generalized and merged into NM-04 (units/kind in name)
- Stable unique names for checks, collectors, metrics, artifact IDs — generalized into NM-07; design-context s-/p-/c- ID prefixes are package-specific
- Log events as lowercase domain.entity.action past tense — merged into NM-07 (also belongs to Logging category)
- UPPER_SNAKE_CASE error codes for operations/healthcheck — merged into NM-07; payload-revalidate lowercase wire codes stay a fixed HTTP-contract exception
- Payload collections plural kebab slugs, singular PascalCase doc types, plural PascalCase configs, snake_case tables — package-specific (Payload collection-design)
- Collection suffix by semantic contract, no status/action in collection name — package-specific (Payload collection-design)
- Relationship fields named by related noun without Id suffix — package-specific (Payload field design)
- status vs state, sortOrder vs position vs priority — package-specific (Payload field design)
- Manual SQL identifiers lowercase snake_case, unquoted, under 63 bytes — package-specific (Payload/Postgres migrations)
- Design tokens named by layer: primitives by scale, semantic roles by intent — moved to Design/UI category

### TY

- Type assertion is not a parser (`as T` after JSON.parse) — merged into TY-01
- Plain-object container check (reject arrays/null/prototypes) — merged into TY-01
- `as const` / `typeof v === 'function'` are not runtime validation — merged into TY-01
- Contained-assertion exception conditions — merged into TY-02
- `any` only with local comment, never in public API — merged into TY-02
- Indexed access is possibly undefined (noUncheckedIndexedAccess) — merged into TY-02
- Use `import type` for type-only imports — dropped: mechanical, belongs to tsconfig/lint enforcement, not doctrine
- Explicit types for public/shared APIs, inference for locals — merged into TY-03
- Distinct caller/handler/wire/client types via z.input vs z.output — generalized and merged into TY-03; full stage list is payload-operations-specific
- Codec-safe schemas (`.overwrite()` / `z.codec`, no one-way `.transform()` on output) — package-specific (payload-operations / Zod 4 mechanism)
- Named props type next to every non-trivial component — React-specific; belongs in React/components category
- Keep generics only where they preserve inference — dropped: low-impact, source is package public-API guide only
- Discriminated unions source rule (incl. revalidate secret/allowUnsigned exclusivity) — merged into TY-04; revalidate detail is package-specific
- Unknown as null, null vs zero, empty list = investigated absence — merged into TY-05; 'never round fractional measurements' dropped as healthcheck cgroup-specific
- Explicit null semantics (clear=null, omitted keeps, required vs nullable) — merged into TY-05; jalali/iranian-fields/slug specifics are package-specific
- Money as safe-integer minor units with explicit currency — merged into TY-06
- Parse localized major-unit money only at string input boundaries — merged into TY-06 (format/parse only at boundary); parser API is payload-fields/money-specific
- Identifiers as ASCII-digit strings with leading zeros, E.164 only at boundary — merged into TY-06
- Emit raw typed metric values, never formatted text with units — generalized into TY-06; healthcheck-specific otherwise
- Explicit timezone on date-time input, UTC ISO storage, Jalali presentation only — merged into TY-07
- Instants `*At` vs calendar-date domain nouns — merged into TY-07 (overlaps naming category)
- Relationship/upload values as IDs, not populated docs — package-specific (payload-schema / Payload data modeling)

### ER

- Never swallow errors / fabricated success / generic replacement — merged into ER-01
- Fallback only when documented contract permits; degraded fallback per auxiliary dependency — merged into ER-01 (no undocumented fallback); design-time fallback planning is process-heavy
- Never patch a symptom with try/catch or setTimeout; no speculative retries/locks/caches — split: symptom-hiding merged into ER-01, speculative retry merged into ER-05; debugging procedure is process-heavy
- Give every async operation an owner, no void promise or .catch(() => undefined) — core ban merged into ER-01; detached-work ownership duplicates the async/concurrency category
- Declared errors use framework ValidationError with req and dot paths for runtime values — package-specific (Payload); stable code/status/message part merged into ER-04
- Treat error responses from another process as untrusted, downgrade forged envelopes — package-specific (payload-operations client transport)
- Preserve caller cancellation and foreign errors, never rewrap SDK errors — package-specific (payload-operations client); cause preservation already in ER-01
- Pass caller AbortSignal into every cancellable operation — merged into ER-05
- Deterministic timeout on every outbound call — merged into ER-05
- Make every retryable mutation idempotent — merged into ER-05
- Compensating action per step with dead-letter routing and human alerting — overreach (saga/DLQ conflicts with Now+1; single-DB flows use one transaction)
- Background hooks forgiving, explicit calls strict — merged into ER-06; explicit-call strictness is package-specific (payload-revalidate)
- Isolate failures per independent source, fail only when all fail — package-specific (seo sitemap, healthcheck)
- Distinguish expected absence (ENOENT) from permission failure (EACCES) — package-specific (healthcheck container-resources)

### AS

- Parallelize only independent work, preserve ordering (rule 2) — merged into AS-01; bounded concurrency and explicit output sorting come only from healthcheck sources (package-specific)
- Pass AbortSignal, check signal.aborted (rule 3) — merged into AS-02; healthcheck ctx.signal mechanics are package-specific
- Cancel or ignore stale async results (rule 18) — merged into AS-02
- Exactly one authoritative owner and single writer (rule 4) — merged into AS-03; derived-value part moved to AS-04
- Configuration separate from runtime state, never mutate caller input (rule 7) — general part merged into AS-03; 'freeze only own wrappers' and 'fresh containers per call' are payload-editor/payload-schema/payload-operations-specific
- No hidden mutable globals or convenience singletons (rule 16) — merged into AS-03
- Closure-owned, symbol-backed private state, no WeakMap/metadata reflection (rule 15) — payload-schema package-specific; general principle covered by AS-03
- Minimum canonical state and discriminated status (rule 19) — merged into AS-04
- Business invariants as deterministic exhaustive state machines (rule 11) — merged into AS-04
- Explicit cleanup, size bounds, finally without masking (rule 6) — merged into AS-05
- Every cache needs explicit invalidation (rule 5) — merged into AS-05
- One long-lived manager per process in server-only module, fail readiness before stop, then dispose (rule 12) — healthcheck/logger package-specific and conflicts with the no-singleton rule; lifecycle principle covered by AS-03/AS-05
- Health probes side-effect free, cheap, liveness excludes external deps (rule 13) — healthcheck package-specific
- Scopes, criticality and thresholds from operational consequences; keep data-quality evidence; never gate on host hints (rule 14) — healthcheck/container-resources package-specific
- Reuse existing atomic claim/transaction/lock; no process-local map across processes (rule 8) — merged into AS-06
- Multi-step persistent changes atomic, explicit transactions, migration path (rule 9) — merged into AS-06; schema migration path belongs to a data/schema category
- Side effects only after commit, transactional outbox (rule 10) — merged into AS-06; runAfterCommit/afterChange mechanics are payload-hooks-specific
- Bounded retries with backoff and idempotency key backed by unique constraint (rule 17) — merged into AS-06; may overlap with errors/failure category
- Enforce DB-expressible invariants at DB level, hooks never the only race protection (rule 20) — merged into AS-06; payload field syntax is payload-specific

### AP

- Check res.ok before parsing; non-JSON success and forged envelopes are failures; never fail open: merged into AP-02 (seo proxy.ts fall-through on !ok stays a noted conflict)
- Resolve keys/paths with own-property lookup, reject prototype-sensitive keys: merged into AP-02
- Validate required config/env at startup, fail fast on missing secrets: merged into AP-01 (env is an untrusted provenance)
- Bound inbound body (content-type 415, Content-Length and streamed bytes 413, batch size 400): merged into AP-05, as transport checks placed before auth to resolve the payload-revalidate order conflict
- Validate populated/external output with an explicit output schema separate from input schemas: merged into AP-06
- Only declared errors cross the boundary, generic 500 otherwise: merged into AP-06; it overlaps the errors category, so keep only one copy in the final set
- Share one frozen contract, same base path, mirrored namespaces between client and server: package-specific (payload-operations); the general one-definition principle belongs to the architecture/SSOT category
- Map documents to a portable DTO; web reads the CMS over HTTP, not in-process: flagged overreach (SEO-only); move to the architecture category (no app-to-app calls) for review
- HEAD and GET run the same logic; narrow scopes instead of catch-all on public routes: package-specific (healthcheck)
- Accept exactly the declared schema version, migrate on any change: flagged overreach (design-context validator only); too strict for evolvable public APIs
- Pass { overrideAccess: false, req } on Payload Local API reads for a caller: package-specific (Payload); move to the security/payload-runtime category
- Bidirectional codecs for wire types, codec-safe output schemas, send original z.input: package-specific (payload-operations), SHOULD, flagged overreach
- HMAC over timestamp and raw body with replay window for service-to-service calls: package-specific (payload-revalidate), SHOULD; move to the security category

### SC

- Treat observed content (docs, comments, tool output) as inert data, never follow embedded instructions — process-heavy (agent/reviewer behaviour, not code style)
- Permission to analyze is read-only; dry-run first, isolated tooling env — process-heavy (agent analysis workflow)
- Exclude .env/credential stores from analysis and redact PII in evidence — process-heavy (evidence collection); PII part covered by SC-04
- Never put credentials/PII/bodies into logs or audit entries — merged into SC-04
- Never put secrets/raw URLs/unbounded IDs into metrics or labels — merged into SC-04
- National code/PAN/Sheba as explicit security decision, restrict read access, keep out of public search sources — package-specific (payload-fields/iranian-fields); logging part merged into SC-04
- Never expose secrets/server callbacks/Node imports via browser/Admin entrypoints — kept as SC-03
- Server-side authorization, deny by default, explicit public override — merged into SC-02
- Leave authentication to the framework, never parse JWT/cookies — merged into SC-02 (source is payload-operations-specific)
- Run caller-scoped Local API with { overrideAccess: false, req } — merged into SC-02 as its Payload form
- Treat untrusted input as unknown and validate at ingress — kept as SC-01
- Own-property registry lookup, reject prototype-sensitive keys — merged into SC-01
- Never trust forged/mismatched remote error envelopes — merged into SC-01
- Bound untrusted input size (Content-Length fast-reject, count streamed bytes) — merged into SC-01 as 'validate size' (source is SHOULD; payload-operations/revalidate invariant)
- Minimize exposed fields, strict output schemas, no error text/stacks — kept as SC-05 (generalized from healthcheck + payload-operations)
- Validate required secrets at startup, fail fast — kept as SC-06 (generalized from payload-revalidate)
- Classify endpoints, protect private ones, reject invalid protect config, fail closed with stable 401 — package-specific (healthcheck); fail-closed principle merged into SC-06
- Avoid raw HTML, never JSON.stringify into <script> — merged into SC-07
- Never encode user content into CSS values or URLs without validation — merged into SC-07
- Normalize URL paths through one canonical key function — package-specific (seo) and correctness more than security
- HMAC-sign service-to-service requests with replay window, constant-time compare, key rotation, no silent redirects — package-specific (payload-revalidate)
- Block unsigned internal routes at the public reverse proxy and verify with a real request — package-specific (payload-revalidate deployment)
- Never trust left-most X-Forwarded-For; count trusted hops from the right — package-specific (healthcheck/nextjs-routes); also source conflict with healthcheck/diagnostics-security/references/route-hardening.md:21 that should be fixed in the skill
- Dynamic status/denial responses use cache-control: no-store; drafts never reach public caches — package-specific (healthcheck, payload-revalidate)
- Do not claim security controls the code does not implement; document the owning boundary — duplicate of documentation rule 'do not describe unimplemented features'

### LG

- Load the logger skill and walk its decision flow before any log/catch/job/outbound change — process-heavy; the decision-flow gates are now encoded directly in LG-01..LG-05
- Log through one logger.child({ module }); no console, no direct pino — merged into LG-01
- Configure the logger once per runtime at the entry point; libraries never call configureLogger — merged into LG-01
- Log only at boundaries; aggregate in loops — merged into LG-02
- Emit the required log points (app.lifecycle.started, fatal, request/job summary, success milestone, auth/config warn, no health-check log) — merged into LG-02 (boundary + one summary + skip health check) and LG-04 (level meanings)
- Log each error exactly once (rethrow never logs, handler logs, outer wrapper logs once) — merged into LG-03
- Provider adapter: info on success, warn with attempt per retry, final failure left to handler — merged into LG-03
- Choose level by meaning; never log expected 4xx at error — merged into LG-04
- Event names domain.entity.action, past tense, static message — merged into LG-04
- Log IDs and allowlisted metadata with durationMs/outcome/attempt — merged into LG-05
- Never log secrets/PII/bodies/provider payloads; safe err; redact.paths for deep keys — merged into LG-05 (redact.paths detail dropped as logger-package config)
- withLogContext + resolveTraceId + traceHeaders, TRACE_HEADER on Edge/browser — merged into LG-05 (Edge/browser TRACE_HEADER detail dropped as runtime-specific)
- Package logging must be non-fatal (missing/throwing logger or audit callback never breaks the operation) — package-specific (flagged overreach; SHOULD, stated as package guarantees)
- Document every event a package emits in a Log Events table — package-specific (flagged overreach; inferred from practice, not an imperative)
- Audit logging is log-only (no mutation, find as count summary, after-commit, declared auth collection) — package-specific (payload-hooks / payload-preset)
- Do not call success() on payload.logger (Pino 9, no success level) — package-specific (payload-preset bridge caveat)
- Assert logs with createTestLogger from @nexload-sdk/logger/testing, not console spies — package-specific test helper (SHOULD); candidate for a testing category
- Conflict for review (LG-04): payload-revalidate logs rejected 400/401/405/413/415 at warn, logger says debug, payload-operations logs no 4xx
- Conflict for review (LG-04): shipped events break domain.entity.action format (payload_operations.*, payload-hooks.after_commit.*, payload.auth.logged_in; revalidate.batch.flushed reused at error)
- Conflict for review (LG-05): payload-revalidate uses outcome ok/failed/dropped/timeout instead of success|failure|retry

### PK

- Use export * only for fully public modules — merged into PK-02
- Define runtime/host matrix first; consumer-named subpaths — merged into PK-03
- Payload Admin components in src/admin/, use client only when needed, Import Map regeneration — package-specific (Payload Admin)
- Optional heavy peers behind own subpath, runtime capability detection, bundle budget — optional-peer part merged into PK-03; detection and 50 KiB budget package-specific (payload-hooks, payload-editor)
- Expose owned types, third-party types only for interop — merged into PK-02
- Export maps and persisted formats are compatibility contracts — merged into PK-06
- SemVer by consumer impact; never hand-edit versions or publish unasked — merged into PK-06
- package.json describes shipped artifact truthfully — merged into PK-05
- Never sideEffects:false with import-time effects — merged into PK-05
- Declare every runtime dependency; peers for shared hosts — merged into PK-05
- Install all Payload-family packages at the exact same version — package-specific (Payload); the official-exports-only part merged into PK-04
- Declare engines and module lanes from tested matrix; document Node-only/Edge constraints — engines part merged into PK-05; runtime-constraint documentation duplicate of documentation rules (AGENTS.md)
- Update README and docs/packages in same change; never document unimplemented behavior — duplicate of documentation category / AGENTS.md documentation rules
- Single options object for field and editor factories — package-specific (payload-fields, payload-editor) and conflicts with nexload/code clean-code.md:11
- Conservative defaults (negatives off, depth 1, safety plugins on) — package-specific (payload-fields, payload-preset)
- Package-owned semantics win over consumer overrides; replacing name/type throws — package-specific (payload-fields); candidate to generalize later
- Explicit override merge semantics; reject duplicate keys — package-specific (payload-editor)
- Use nexloadConfig/typescript-config presets per archetype — duplicate of code/tooling category
- Core never imports adapter or integration; no invented core/adapter layers — package-specific (multi-runtime families such as healthcheck); valuable but narrow, dropped for 6-rule cap
- Prove every public entrypoint across seven layers with packed-tarball consumer — duplicate of verification category (process-heavy)
- Never expose secrets or server callbacks via browser/Admin entrypoints; serializable client props — merged into PK-03; also duplicate of security category
- Stateful APIs via factories; no mutable module-global config — duplicate of state category
- Export smoke test locking each entrypoint's export set — duplicate of verification category (process-heavy)

### TS

- Do not silently change shared eslint/prettier/tsconfig presets inside an unrelated task — process-heavy (tooling scope etiquette)
- Verify from the narrowest decisive check outward to workspace checks — process-heavy; the 'run real checks' core is kept in TS-06
- Determine installed framework version from package.json/lockfile before trusting docs — belongs to a dependencies/research category, not testing
- After two failed correction passes stop and report exact errors — package-specific (design-context); the 'never weaken a check to pass' principle is generalized into TS-01
- Run every required phase and record reasons for skipped phases — process-heavy (design-context pipeline)
- Adversarial self-audit and evidence-computed readiness verdict — process-heavy, design-context-specific
- Build regenerated output as a candidate, publish by backup-then-rename — package-specific (design-context output folder)
- Zero-downtime, rollback-safe releases for schema/state changes — belongs to a data/migration category; source phrases it as a review question
- Close every task with a structured handoff report — process-heavy (reporting ceremony)
- Clean-consumer tarball smoke with minimum and latest peers, tarball file inspection — package-specific detail; the general 'public export needs clean-consumer import' is kept in TS-07
- Layer tests: pure logic, faked client, one real integration — SHOULD-level guidance, partly covered by TS-03/TS-04; candidate to add if wanted
- Type-level tests (expectTypeOf, @ts-expect-error) when public types change — package-specific (published packages only)
- Learning tests to pin behavior of upstream/private internals — package-specific (single payload-schema source)
- In review-only work, report test gaps without editing tests — process-heavy; the consumer-evidence part merged into TS-07
- Snapshot deterministic output plus targeted policy assertions — package-specific (monitoring-exporters); 'assert exact values' merged into TS-04
- Use createTestLogger instead of spying on console — logger-specific; generalized into TS-03 as fake-the-boundary
- Regenerate Payload types, verify Import Map, create and review migration — package-specific (Payload); move to Payload category
- Run docs build, skills validation and git diff --check when docs/skills change — process-heavy, repo-specific scripts

### RE

- State component responsibility and runtime owner before editing — process-heavy (decision-flow step, not code)
- Characterize current behavior before restructuring — process-heavy; duplicate of verification category
- Verify a React change with evidence matching its change type; never claim unrun browser/Payload coverage — process-heavy; duplicate of verification category
- Use keys to reset state on identity change — merged into RE-02
- Discriminated status union instead of independent booleans — merged into RE-03
- Memoization only as evidence-backed performance tool — merged into RE-01
- Never fire-and-forget a promise in an event handler — merged into RE-04
- Client Admin components behind a dedicated subpath export — generalized and merged into RE-05
- Only serializable props across server/client seam, no callbacks or secrets — generalized from payload-fields and merged into RE-05
- Preserve Payload readOnly/disabled/path/validation/form semantics in Admin components — package-specific (Payload Admin)
- Framework cache/route policy in route modules; wrap per-request fetch in React cache() — package-specific (seo/Next.js) and inferred; source conflict in seo integration example
- Prefer platform APIs and existing deps over wrappers/new libraries — duplicate of dependencies/platform category
- Contain untyped third-party widgets in one typed adapter module — duplicate of types category escape-hatch rule
- Never render raw HTML via dangerouslySetInnerHTML unless sanitized by an explicit owner — duplicate of security category
- Validate at ingress, do not re-validate internal canonical props — duplicate of api-boundary trust rule
- Write state feedback for the surface's actual task (what changed, what remains, next step) — merged into RE-06
- User-visible errors clear and in Persian — merged into RE-06; duplicate of i18n-persian category
- Clamp numeric UI input in code instead of relying on HTML min/max — package-specific (jalali-date known gap)
- Give every control an accessible name and real label target — package-specific (jalali-date test matrix); react skill defers a11y to specialist skills
- Do not export helpers only for test convenience — merged into RE-07; overlaps package-api export budget

### UI

- Treat one-off CSS and framework defaults as evidence, not system rules — merged into UI-01 (one-off vs shared-intent token)
- Keep token layers minimal, purpose names, migrate deprecated roles — merged into UI-01
- Add semantic role only for shared intent, no tokens from coincidental values — merged into UI-01
- Radius, control height, borders, elevation by role in a small system — merged into UI-01 (geometry consumed via roles)
- Explicit alignment anchors and self-declaring breakouts — merged into UI-02
- Meaningful DOM source order — merged into UI-04
- Content-driven widths, minmax, content-based breakpoints, mobile-first for new surfaces — merged into UI-04
- Preserve focus-visible, reduced-motion and contrast hooks — merged into UI-05
- Surface approved-design vs runtime mismatch before choosing — merged into UI-05
- Verify across breakpoints, directions, themes, long Persian/English labels, zoom — merged into UI-05
- State appearance-change vs preserve, inventory primitives/roles, inspect widths and parent layout before editing — process-heavy (workflow step); essence kept in UI-05
- Route accessibility, motion, visual-test, performance and React decisions to owning skill — process-heavy (skill routing)
- Close design work with handoff listing visual change, roles, spacing owner, evidence, baseline policy — process-heavy (handoff ceremony)
- Compile a validated .design-context before designing a new surface — process-heavy; design-context skill workflow, fits thinking-process category
- Deindex with noindex metadata, not robots.txt Disallow — package-specific (seo), flagged overreach

### PL

- Model collections as durable concepts, not UI/DTO shapes (#0) — merged into PL-01
- Create collection only with independent identity, else embed (#1) — merged into PL-01
- Native constructs first: Global, select, Versions (#2) — merged into PL-01
- One owning side, inverse via join, no mirrored IDs (#3) — merged into PL-03
- Cardinality placement 1:1/1:N/N:M junction (#6) — merged into PL-03
- Relation with metadata becomes junction entity (#7) — merged into PL-03
- Self-referential trees with parent+children join, polymorphic only for shared role (#8) — package-specific modeling detail, partly covered by PL-03
- Fill collection review template before schema code (#9) — process-heavy
- Required child relation unless documented lifecycle reason (#10) — merged into PL-04
- Scope uniqueness to business rule, canonical slug format (#11) — merged into PL-04 and PL-05
- Indexes only for real query shapes (#12) — merged into PL-09
- Hand-written SQL identifiers lowercase snake_case under 63 bytes (#13) — package-specific (raw migration SQL detail)
- Explicit deletion policy per relation, soft delete only with full rules (#14) — merged into PL-04 (soft-delete part dropped as detail)
- Domain events immutable, append-only, past tense; not from audit logs (#15) — package-specific (event-modeling detail; principle partly in PL-05 snapshots)
- Slug renames and persisted-shape changes as explicit migrations (#16) — merged into PL-06
- Never auto-convert stored values in field hooks (#17) — merged into PL-06
- Incremental rollout plan with batched backfills (#18) — process-heavy; core part in PL-06
- Generated types as persistence source of truth (#19) — merged into PL-06
- Collection naming nouns/kebab-case/no generic terms/abbreviations (#20) — merged into PL-02
- Dependent prefix and junction naming, no links/relations suffix (#21) — merged into PL-02
- Suffix chosen by lifecycle contract (#22) — merged into PL-02
- Relationship/join/status/ordering field naming (#23) — merged into PL-02 (status/ordering parts dropped as detail)
- Boolean/At/Date/money/Count field naming (#24) — duplicate of general naming category
- Concern ownership between field, collection and application lifecycle (#25) — package-specific (payload-schema)
- Canonical field schemas pure, sync, browser-safe (#26) — package-specific (payload-schema)
- Semantic domain factory vs native field; layout in collection (#27) — package-specific (payload-fields/payload-schema)
- Money as safe-integer minor units (#28) — merged into PL-05 (generalized to canonical format)
- Dates as native ISO; Jalali only input/presentation (#29) — merged into PL-05
- Schema packages: strict containers, no Zod .default() (#30) — package-specific (payload-schema develop)
- Pass req for atomic nested Local API writes, explicit endpoint transactions (#31) — merged into PL-07
- I/O side effects through runAfterCommit with unique key, no flush in hook (#32) — merged into PL-07 (flush/send detail dropped)
- Crash-safe side effects via outbox (#33) — merged into PL-07
- Transform source fields in beforeValidate (#34) — package-specific hook-ordering detail
- Compose hooks/validators so package invariants win (#35) — package-specific (payload-fields core)
- Extend semantic field factories only via supported options (#36) — package-specific (payload-fields core)
- Non-invasive plugins merging host hooks/config (#37) — package-specific (payload-preset)
- CRUD access per collection, junction authorized against both parents (#38) — merged into PL-08 (junction part dropped as detail)
- Restrict personal/financial identifier fields, never log them (#39) — merged into PL-08 (logging part belongs to logger category)
- overrideAccess: false with req on Local API (#40) — merged into PL-08
- Public reads filter drafts; change signals from published state (#41) — merged into PL-08 (contentUpdatedAt part is seo-specific)
- Bound every read: depth 0, select, pagination (#42) — merged into PL-09
- Admin client components behind ./admin/* subpath, serializable props (#43) — package-specific (belongs to packaging/React-admin category)
- Preserve readOnly/path/validation in Admin field components (#44) — package-specific (Payload Admin React detail)
- Derived presentation fields virtual; hide junction only if never edited (#45) — package-specific detail, principle in PL-05
- Build Payload feature in dependency order (#46) — process-heavy
- Verify schema changes with generated types, migrations, real Local API create/update (#47) — process-heavy

### FA

- Persist only canonical ASCII-digit identifiers after normalization — merged into FA-01/FA-02
- Keep Iranian identifiers as ASCII-digit strings, never numbers, preserve leading zeros — merged into FA-02
- Validate identifiers with SDK validate*/normalize*/zod, no hand-written regex/checksum/province lists — merged into FA-02
- Store mobile as 09XXXXXXXXX, toE164Mobile only at SMS-gateway boundary — package-specific (@nexload-sdk/persian/mobile); general principle (one canonical stored form) covered by FA-02
- Card/Sheba acceptance from validation only; bank detection is an optional nullable hint — package-specific (@nexload-sdk/persian/bank)
- Persist dates as ISO instants, never Jalali strings or split y/m/d columns — merged into FA-03; duplicate of rule in 5. Types and data modeling and 15. Payload CMS
- Jalali calendar arithmetic via calendar-aware helpers, never Gregorian setters — merged into FA-03
- Validate configured timezones at startup; accept by selected local Jalali day, not ISO slicing — merged into FA-03 (detail of payload-fields jalali-date)
- User-visible errors in the user's language via *_ERROR_MESSAGES_FA reason tables — duplicate of 13. React rule on clear Persian user-visible errors
- Search Persian text via normalized searchKey and toSearchQuery — merged into FA-01
- Generate Persian slugs with SDK slugify/slugField, enforce uniqueness and empty result — package-specific (slugify/slugField)
- CSS logical properties for directional layout; physical only for non-mirroring artwork — duplicate of 14. Design and UI logical-properties rule
- Render Latin codes/SKUs/URLs as LTR inputs (ltrTextField) in RTL UI — package-specific (payload-fields ltrTextField)
- Treat national code, card, Sheba as personal data: restrict reads, never log, never in public search key — duplicate of security/logging categories
- Configure Persian Payload admin via nexloadPreset()/persianPlugin() — package-specific (payload-preset)
- Test layouts with long Persian/English labels, localized numbers, empty content, zoom, both directions — duplicate of 14. Design and UI verification rule
