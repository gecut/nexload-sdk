# ایده‌های الگوهای تکرارشونده — سند موقت

> سند موقت (۲۰۲۶-۱۱-۲۸). منبع: دور دوم کشف الگو با Codex و Antigravity، با ادعاهای چک‌شده در سورس.
> جزئیات و شواهد: `docs/research/recurring-patterns/SYNTHESIS-ROUND2.md` و `BRIEF-ROUND2.md`.
> کدها اسکیس حدودی‌اند، نه API نهایی. هیچ‌کدام هنوز طراحی یا تأیید نشده.

برای هر ایده: سناریو امروز (چه چیزی خراب می‌شود)، همان سناریو با پکیج، و نظر درباره value.

---

## ۱. HTTP boundary (CORS allowlist + شکل خطای عمومی)

**پروژه‌ها:** persianpartshop، choobinoo، cloud-app، zarbit، nexload-e-commerce (۵).

**امروز:** کاربر در persianpartshop لاگین است و صفحه `evil.com` را باز می‌کند:

```ts
const r = await fetch("https://api.persianpartshop.ir/rpc/me", { credentials: "include" });
await r.json(); // phone, orders, address
```

سرور هر `Origin` را برمی‌گرداند (`origin => origin || '*'` با `credentials: true`).
مرورگر `Access-Control-Allow-Origin: https://evil.com` و `Allow-Credentials: true` می‌بیند و
اجازه خواندن می‌دهد. شواهد:

- `persianpartshop.ir/apps/api/src/server.ts:44`
- `choobinooo.ir/apps/api/src/rpc/index.ts:34`
- `cloud-app/apps/server/src/main.ts:31`

جدا از آن، خطای خام Drizzle مثل
`duplicate key value violates unique constraint "users_phone_key"` به کلاینت می‌رسد.

**با پکیج:**

```ts
import { createCorsOriginCheck, toPublicError } from "@nexload-sdk/http-boundary";

app.use("*", cors({
  origin: createCorsOriginCheck(env.CORS_ORIGINS, { credentials: true }), // empty list => throws at boot
  credentials: true,
}));
app.onError((err, c) => c.json(toPublicError(err, c.get("requestId")), statusOf(err)));
// => { code: "PHONE_TAKEN", field: "phone", requestId } — no SQL, no stack
```

`evil.com` هیچ header مجازی نمی‌گیرد و مرورگر بلاکش می‌کند.

**Value:** بخش CORS **بالا**. حفره واقعی در ۳ پروژه است و کد حدود ۳۰ خط. هر سه framework
(Hono، oRPC `CORSPlugin`، Nest) تابع `origin` قبول می‌کنند، پس یک تابع برای همه کافی است.
بخش error envelope **متوسط**، چون zarbit نسخه خوبش را دارد و کار بیشتر استخراج است.
اگر auth این پروژه‌ها با header bearer باشد نه cookie، ریسک CORS کمتر است، ولی تنظیم همچنان غلط است.

> هشدار امنیتی: این مورد مستقل از ساخت پکیج باید در هر سه پروژه بررسی و اصلاح شود.

---

## ۲. گارد عملیات مخرب روی دیتابیس

**پروژه‌ها:** persianpartshop، rasad-srm، nexload-e-commerce، faralist، choobinoo (۵).

**امروز:** developer برای debug، `DATABASE_URL` پروداکشن را در `.env` گذاشته و یک هفته بعد یادش رفته:

```bash
pnpm --filter cms reset-db
# Dropping public schema...  => DROP SCHEMA IF EXISTS public CASCADE on PROD
```

- `nexload-e-commerce/apps/cms/src/scripts/reset-db.ts:3-18` هیچ چک محیطی ندارد و اگر `DATABASE_URL` خالی باشد به آدرس هاردکد برمی‌گردد.
- faralist فقط `=== 'production'` را چک می‌کند؛ `staging` یا مقدار unset اجرا می‌شود.
- choobinoo seed را در `onInit` فقط با یک flag اجرا می‌کند.
- persianpartshop و rasad هر کدام چک loopback و الگوی اسم DB را جدا و متفاوت نوشته‌اند.

**با پکیج:**

```ts
import { assertSafeDbTarget } from "@nexload-sdk/db-guard";

assertSafeDbTarget(process.env.DATABASE_URL, {
  allowedEnvs: ["development", "test"],
  requireLoopback: true,
  dbNamePattern: /_(dev|test|seed)$/,
});
// throws: refusing destructive operation: host "db.internal" is not loopback
await client.query("DROP SCHEMA public CASCADE");
```

**Value:** **بالا برای هر حادثه، با تکرار کم.** خسارت برگشت‌ناپذیر است و کد حدود ۴۰ خط، بدون
وابستگی. ۵ پروژه این را دستی نوشته‌اند (یا ننوشته‌اند). ارزان‌ترین بیمه این لیست.

---

## ۳. Service fetch (کلاینت HTTP داخلی)

**پروژه‌ها:** persianpartshop، zarbit، choobinoo، nexload-e-commerce (۴).

**امروز:** web در choobinoo موقع SSR سیگنال request را پاس می‌دهد تا اگر کاربر رفت، fetch قطع شود:

```ts
await payloadFetch("/api/products", { signal: request.signal });
// inside: const signal = init?.signal ?? AbortSignal.timeout(5_000);
```

با پاس‌دادن signal، timeout پنج‌ثانیه‌ای حذف می‌شود
(`choobinooo.ir/apps/web/src/shared/lib/payload.ts:17`). اگر CMS hang کند، worker SSR تا ابد
منتظر می‌ماند و درخواست‌ها روی هم جمع می‌شوند. در پروژه دیگر، retry روی 502 برای `POST` هم
اجرا می‌شود و سفارش تکراری می‌سازد. persianpart `sdk.ts` با `AbortSignal.any` درست انجامش داده.

**با پکیج:**

```ts
const cms = createServiceFetch({ baseUrl: env.CMS_URL, timeoutMs: 5_000, retries: 2 });
await cms("/api/products", { signal: request.signal }); // AbortSignal.any([caller, timeout])
await cms("/api/orders", { method: "POST", body });     // never retried
// redirect: "error", credentials: "omit", body.cancel() before retry
```

**Value:** **متوسط رو به بالا.** ارزشش در reuse است: فرستنده `payload-revalidate`، adapterهای
پرداخت و transport پیامک همه همین را لازم دارند. هشدار: `ky` همین حالا timeout و retry فقط
روی متدهای idempotent را دارد. قبل از ساخت باید سنجید که یک preset نازک روی `ky`
(redirect + ترکیب signal) کافی است یا نه. ساختن یک کلاینت از صفر انتخاب گرانی است.

---

## ۴. آپلود امن تصویر + blur placeholder

**پروژه‌ها:** persianpartshop، choobinoo، nexload-e-commerce، faralist، story-frame (۵).

**امروز، دو سناریو:**

- API در persianpart فقط پسوند را چک می‌کند و `.svg` هم مجاز است. یک نفر `logo.svg` با
  `<script>` آپلود می‌کند. فایل از همان دامنه سرو می‌شود و وقتی ادمین بازش کند، stored XSS است.
  مسیر دیگر همان پروژه (`mcp/transfers.ts`) بایت‌ها را با `sharp` decode می‌کند و سقف 40MP دارد.
  choobinoo هم `image/*` (شامل SVG) را قبول می‌کند و به `file.type` کلاینت اعتماد دارد.
- یک PNG با ابعاد 20000×20000 ولی حجم 200KB آپلود می‌شود. `sharp` در Payload decode می‌کند،
  حافظه منفجر می‌شود و CMS کشته می‌شود (decompression bomb).

ساخت blur هم سه شکل دارد: `sharp` با gradient هشت‌در‌هشت، `plaiceholder`، و فراخوانی shell `cwebp`.

**با پکیج:**

```ts
import { inspectRasterImage, renderBlurCss } from "@nexload-sdk/media-guard";

const meta = await inspectRasterImage(bytes, {
  maxPixels: 40_000_000,
  allowFormats: ["jpeg", "png", "webp", "avif"],
}); // checks real bytes, not file.type or extension; throws on svg/pdf
const filename = `${meta.safeBasename}.${meta.ext}`;
const blurCSS = await renderBlurCss(bytes, { size: 8 });
```

به‌اضافه یک hook آماده `beforeChange` برای collection مدیا در Payload.

**Value:** بخش guard **بالا** (امنیتی)؛ persianpart یک مسیرش را درست نوشته و کار استخراج است.
بخش blur **پایین تا متوسط** (راحتی، با ۳ پیاده‌سازی متفاوت). `sharp` همین حالا وابستگی Payload
است، پس هزینه کم است. v1 فقط guard؛ blur اختیاری.

---

## ۵. IP واقعی کلاینت + rate limit

**پروژه‌ها:** nexload-e-commerce، zarbit، persianpartshop، mechatron (۴).

**امروز:** تأیید OTP در nexload-e-commerce:

```bash
for i in $(seq 1 1000000); do
  curl -H "X-Forwarded-For: 10.0.$((RANDOM%255)).$((RANDOM%255))" -d '{"code":"'$i'"}' .../verify
done
```

`nexload-e-commerce/apps/api/src/middleware/rate-limit.ts` به `cf-connecting-ip`، `x-real-ip` و
`x-forwarded-for` از هر کسی اعتماد می‌کند. هر درخواست bucket تازه می‌گیرد، پس کد شش‌رقمی
بدون محدودیت brute force می‌شود. `Map` بی‌سقف هم بزرگ می‌شود (نشت حافظه). با spoof کردن IP
قربانی هم می‌شود او را lock کرد. zarbit همزمان یک limiter با `pg_advisory_xact_lock` و یک `Map`
محلی دارد؛ persianpart فقط cooldown ارسال مجدد per-phone دارد.

**با پکیج:**

```ts
const ip = resolveClientIp(req, { trustedProxies: env.TRUSTED_PROXIES }); // header trusted only from proxy
const limiter = createRateLimiter({ store: pgStore(db), windowMs: 60_000, max: 5 });
await limiter.consume(`otp-verify:${ip}`); // throws 429 { retryAt }
```

**Value:** **بالا**، ولی جایش داخل ماژول OTP برنامه‌ریزی‌شده (#3 دور اول) است، نه پکیج جدا.
تنظیم درست `trustedProxies` به deployment (Docker + Traefik) بستگی دارد و دقیقاً همین سختی
دلیل بودنش در پکیج است. store پستگرس پیچیدگی اضافه می‌کند؛ برای شروع حافظه با سقف کافی است.

---

## ۶. جستجوی فارسی در SQL

**پروژه‌ها:** persianpartshop، zarbit، choobinoo، nexload-e-commerce (۴).

**امروز:**

- کاربر با کیبورد عربی ویندوز `كابل` (کاف عربی) تایپ می‌کند؛ در DB `کابل` است. نتیجه صفر.
- کاربر `دیمر 100%` تایپ می‌کند؛ `%` wildcard می‌شود و همه چیز match می‌شود. `_` هم هر کاراکتری را match می‌کند.

```ts
where: { name: { like: input.query } } // raw — choobinoo, nexload
```

در persianpart یک endpoint (`catalog-query-sql.ts`) حروف و ارقام و ZWNJ را یکی می‌کند و escape
دارد، ولی endpoint کناری (`catalog-browse.endpoint.ts`) فقط escape دارد.

**با پکیج:**

```ts
import { toSearchLikePattern } from "@nexload-sdk/persian/sql";

sql`search_key ILIKE ${toSearchLikePattern(q)} ESCAPE '\\'`
// "كابل 100%" => "%کابل 100\\%%"
```

**Value:** **متوسط**، بسیار ارزان (subpath پکیج موجود `persian`). مستقیم روی کیفیت جستجوی
فروشگاه ایرانی اثر دارد. نکته طراحی: نرمال‌کردن با `translate(...)` در SQL روی هر query راه
درستی نیست. بهتر است ستون `search_key` موقع نوشتن با `toSearchKey` ساخته شود و فقط ورودی query
نرمال شود. این می‌تواند یک hook یا field در `payload-fields` باشد.

---

## ۷. Sitemap کامل

**پروژه‌ها:** choobinoo، nexload-e-commerce، fara-list-landing (+faralist-landing)، mechatron (۴ خانواده).

**امروز:** بلاگ fara-list-landing به ۵۱ پست می‌رسد:

```ts
const posts = await getBlogPosts(); // limit: 50
lastmod = new Date().toISOString(); // every post "changed now"
```

- پست ۵۱ هیچ‌وقت در sitemap نمی‌آید و Google از آن راه پیدایش نمی‌کند.
- `lastmod` همه پست‌ها زمان request است؛ Google یاد می‌گیرد این تاریخ بی‌معنی است و نادیده‌اش می‌گیرد.
- canonical URL بدون escape داخل XML می‌رود؛ `&` می‌تواند XML را خراب کند.
- در nexload اگر یک منبع (مثلاً مقاله‌ها) fail شود، کل entryهای داینامیک حذف می‌شوند و باز 200 برمی‌گردد.

**با پکیج:**

```ts
export default function sitemap() {
  return collectSitemap({
    origin: site.origin,
    paths: ["/", "/blog"],
    sources: [paginated((page) => cms.posts({ page, limit: 100 }), (p) => ({
      path: `/blog/${p.slug}`, lastModified: p.updatedAt,
    }))],
  }); // reads all pages, dedupes, omits unknown dates, failure => error, not silent
}
```

**Value:** **متوسط** برای سایت‌های SEO-محور، کد کم. Next.js خودش خروجی XML را می‌سازد؛ پکیج فقط
پیمایش صفحه‌ها و درستی است. پیشنهاد: کنار JSON-LD (#۱۱) در یک پکیج `@nexload-sdk/next-seo`.

اختلاف نظر: Antigravity این را «config نازک هر سایت» دانست و رد کرد؛ Codex باگ‌های واقعی
درستی پیدا کرد. نگه داشته شد چون باگ‌ها درستی‌اند، نه تنظیمات.

---

## ۸. قرارداد pagination

**پروژه‌ها:** nexload-e-commerce، cloud-app، faralist (۳).

**امروز:** کلاینت `?page=2&limit=20` می‌فرستد. schema فارالیست `z.number()` است و مقدار query
رشته `"2"` است؛ نتیجه 400. در خروجی `total: z.number()` عدد منفی و اعشاری هم قبول می‌کند.
limit پیش‌فرض سرور در پاسخ نیست و کلاینت باید حدس بزند.

**با پکیج:**

```ts
const pages = pageContract({ defaultSize: 24, maxSize: 100, coerce: true });
const page = pages.input.parse(query); // "2" => 2, limit 500 => 100
return { items, ...pages.meta(page, total) }; // { page, size, total, totalPages }
```

**Value:** **پایین.** حدود ۱۵ خط Zod است؛ پکیج جدا هزینه نگهداری‌اش بیشتر از سودش است. به‌صورت
helper داخل یک پکیج contracts یا `payload-operations` مناسب است. پکیج جدا پیشنهاد نمی‌شود.

---

## ۹. بازیابی پیش‌نویس در مرورگر

**پروژه‌ها:** choobinoo، calc.gecut، persianpartshop (۳).

**امروز:** کاربر ۲۰ دقیقه سفارش سفارشی choobinoo را پر کرده. در Safari private یا وقتی quota پر
است، `setItem` خطا می‌دهد. `catch` آن `removeItem` می‌زند و پیش‌نویس **قبلی** هم پاک می‌شود
(`choobinooo.ir/apps/web/src/modules/custom-order/hooks/use-custom-order.ts:552`). بعد از reload
همه چیز رفته و کاربر هیچ هشداری ندیده. estimator در calc.gecut هم خطای نوشتن را بی‌صدا رد می‌کند.
persianpart درست انجامش داده: فرق ویرایش در حافظه و ذخیره‌شده را نشان می‌دهد و retry دارد.

**با پکیج:**

```ts
const draft = openDraft({ key: `custom-order:${userId}`, version: 2, decode: parseOrderDraft });
const saved = draft.read();          // { status: "found" | "empty" | "invalid" | "unavailable" }
if (saved.status === "found") offerResume(saved.value);
if (!draft.write(state).ok) showUnsavedBadge(); // previous draft is kept
```

**Value:** **متوسط رو به پایین.** UX واقعی برای فرم‌های طولانی، ولی سه پروژه شکل‌های متفاوت
دارند (سفارش سفارشی، estimator، درخواست تأمین). فقط مرورگر است و بیرون از هسته معماری Nexload
(CMS/API). پیشنهاد: watch.

---

## ۱۰. `runAfterCommit` (watch، ولی استراتژیک)

**پروژه‌ها:** persianpartshop، nexload-e-commerce (۲) + سه مصرف‌کننده داخل repo.

**امروز:** در persianpart، `afterChange` سفارش پیامک «سفارش شما ارسال شد» می‌فرستد. بعد چک
موجودی در همان تراکنش fail می‌شود و rollback می‌شود. مشتری پیامک سفارشی را گرفته که ارسال
نشده. مکانیزم `lib/committed-sms.ts` وجود دارد، ولی `_notify-order.after-change.ts` و
`supply-requests.collection.ts` هنوز مستقیم `enqueueSms` می‌زنند. nexload در
`lib/postgres-transaction.ts` مقدار `req.transactionID` را بدون `await` می‌خواند، در حالی که
می‌تواند `Promise` باشد.

**با پکیج:**

```ts
import { runAfterCommit } from "@nexload-sdk/payload-hooks";

afterChange: [({ doc, req }) => {
  runAfterCommit(req, `sms:order:${doc.id}`, () => sms.enqueue(orderShipped(doc)));
}] // runs only on commit, dropped on rollback, deduped by key
```

**Value:** **بالا** با اینکه فقط ۲ پروژه دارد. دقیقاً همان مکانیزمی است که داخل
`payload-revalidate` طراحی شد؛ صف پیامک و outbox هم لازمش دارند. اگر یک بار در `payload-hooks`
ساخته شود، سه پکیج داخل repo از آن استفاده می‌کنند. پیشنهاد: **قبل از** `payload-revalidate`
ساخته شود و revalidate از آن استفاده کند.

---

## ۱۱. JSON-LD امن

**پروژه‌ها:** choobinoo (درست)، fara-list-landing و faralist-landing (۲ خانواده).

**امروز:** ادیتور عنوان پست بلاگ را `</script><script>alert(1)</script>` می‌گذارد:

```tsx
<script type="application/ld+json">{JSON.stringify(articleSchema)}</script>
```

`JSON.stringify` حرف `</script>` را escape نمی‌کند؛ تگ script زودتر بسته می‌شود و بقیه HTML
اجرا می‌شود. حتی بدون نیت بد، یک `<` بی‌گناه در عنوان می‌تواند صفحه را خراب کند. choobinoo
در `apps/web/src/shared/lib/structured-data.ts:319` این را درست escape می‌کند.

**با پکیج:**

```tsx
<JsonLd data={articleSchema(post)} /> // escapes <, >, &, U+2028
```

**Value:** **کم‌هزینه، رفع واقعی.** فقط ۲ پروژه، ولی ۱۰ خط است و یک حفره injection را می‌بندد.
کنار sitemap در `next-seo`.

---

## ۱۲. FK RESTRICT + تبدیل `23503` به 409

**پروژه‌ها:** persianpartshop، nexload-e-commerce (۲).

**امروز:** ادمین دسته‌ای را حذف می‌کند که هنوز محصول دارد. بسته به FK پیش‌فرض، یا دسته محصولات
بی‌صدا null می‌شود (داده یتیم)، یا ادمین خطای خام 500 با
`update or delete on table "categories" violates foreign key constraint` می‌بیند.
persianpart این را در سه لایه گارد کرده (به‌اضافه تشخیص چرخه والد با CTE بازگشتی زیر
`pg_advisory_xact_lock`)؛ nexload فقط discount و media را دستی محافظت کرده.

**با پکیج:**

```ts
db: postgresAdapter({ beforeSchemaInit: [restrictForeignKeys({ cascade: ["otps.user_id"] })] }),
hooks: { afterError: [mapDeleteConflict({ code: "REFERENCE_IN_USE" })] }
// => 409 "این دسته هنوز ۱۲ محصول دارد"
```

**Value:** **متوسط.** جلوی از دست رفتن داده را می‌گیرد، ولی به adapter پستگرس/Drizzle و
hookهای schema در Payload وابسته است، پس پیچیده و بین نسخه‌های Payload شکننده است. فقط ۲
پروژه. watch.

---

## جمع‌بندی

| ترتیب | ایده | Value | دلیل |
|---|---|---|---|
| ۱ | `runAfterCommit` | بالا، استراتژیک | پایه revalidate، SMS و outbox |
| ۲ | HTTP boundary (CORS) | بالا، امنیتی | حفره واقعی در ۳ پروژه، کد کم |
| ۳ | DB guard | بالا برای هر حادثه | خسارت برگشت‌ناپذیر، حدود ۴۰ خط |
| ۴ | Media guard | بالا، امنیتی | SVG XSS و decompression bomb |
| ۵ | IP + rate limit | بالا | ادغام در ماژول OTP |
| ۶ | Service fetch | متوسط رو به بالا | پایه مشترک، ولی اول مقایسه با `ky` |
| ۷ | Persian SQL | متوسط | ارزان، subpath پکیج `persian` |
| ۸ | `next-seo` (sitemap + JSON-LD) | متوسط | درستی SEO، کد کم |
| ۹ | Draft recovery | متوسط رو به پایین | فقط مرورگر، شکل‌های متفاوت |
| ۱۰ | FK guard | متوسط | پیچیده و وابسته به adapter |
| ۱۱ | Page contract | پایین | برای پکیج جدا زیادی کوچک |

### گروه‌بندی پیشنهادی پکیج‌ها

- `runAfterCommit` و FK guard: داخل `payload-hooks`.
- `http-boundary`: پکیج مستقل.
- IP + rate limit: داخل ماژول OTP.
- sitemap و JSON-LD: پکیج `next-seo`.
- Persian SQL: subpath `persian/sql`.
- DB guard، media guard، service fetch: هر کدام یک پکیج کوچک.
- Page contract و draft recovery: فعلاً watch.

### کارهای باز

- حفره CORS در `persianpartshop.ir`، `choobinooo.ir` و `cloud-app`: مستقل از پکیج‌ها بررسی و اصلاح شود.
- `persianpart-video` عمیق خوانده نشد.
- `payload-revalidate` طراحی و تأیید شده ولی اجرایش به بعد موکول شده
  (`docs/superpowers/specs/2026-11-26-payload-revalidate-design.md`).

---

## پیوست پژوهش جایگزین‌ها و شاخص‌های نگهداری

این پیوست گزینه‌های مشاهده‌شده برای هر ۱۲ ایده را ثبت می‌کند. مبنای شواهد محلی، اسکن استاتیک ۷۱ مسیر شامل ۲۱ پروژهٔ اصلی، ۴۲ کپی محلی و ۸ مسیر دیگر است. رفتار محیط مستقر و سازگاری ابزارها در اجرا آزموده نشده است.

**روش خواندن آمار** — دانلود npm تعداد ثبت‌شده برای همان پکیج در بازهٔ مشخص است و نصب‌های CI و دریافت به‌عنوان وابستگی را هم می‌تواند در بر بگیرد. ستاره به کل مخزن GitHub تعلق دارد. برای monorepo، ستاره به قابلیت یا زیربخش نام‌برده محدود نیست. وضعیت نگهداری با نسخهٔ دارای برچسب `latest`، تاریخ انتشار در موارد قابل‌تأیید، و وضعیت آرشیو یا آخرین push مخزن توصیف شده است. این داده‌ها سنجهٔ محبوبیت و فعالیت‌اند و کیفیت، امنیت یا سازگاری را اثبات نمی‌کنند. قابلیت‌های بومی زیر آمار محصول میزبان را دارند یا بستهٔ npm مستقل ندارند. [تعریف دانلود npm](https://github.com/npm/registry/blob/main/docs/download-counts.md) · [دادهٔ مخزن GitHub](https://docs.github.com/en/rest/repos/repos#get-a-repository)

**تاریخ برداشت** — ۲۸ نوامبر ۲۰۲۶. بازهٔ یکسان دانلود npm برای همهٔ پکیج‌ها ۲۰ تا ۲۶ نوامبر ۲۰۲۶، شامل هر دو روز است.

### ۱. مرز HTTP

- **سابقهٔ محلی** — Persian Part از Hono و oRPC، چوبینو از oRPC و Cloud App از Nest برای CORS استفاده می‌کنند. Nexload e-commerce فهرست مبدأ و Zarbit نگاشت خطای RPC دارد. [Persian Part](../persianpartshop.ir/apps/api/src/server.ts#L43) · [چوبینو](../choobinooo.ir/apps/api/src/rpc/index.ts#L33) · [Cloud App](../cloud-app/apps/server/src/main.ts#L30) · [Nexload e-commerce](../nexload-e-commerce/apps/api/src/rpc.ts#L487) · [Zarbit](../zarbit/apps/server/src/transport/rpc/rpc-error.ts)
- **Hono CORS** — تنظیم فهرست مبدأ و credential در middleware بومی Hono. `hono`، نسخهٔ `4.13.23`، 108,231,780 دانلود هفتگی، 33,130 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-26`. [نسخهٔ npm](https://registry.npmjs.org/hono/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/hono) · [GitHub](https://github.com/honojs/hono) [مستندات](https://hono.dev/docs/middleware/builtin/cors)
- **oRPC CORS و خطاهای تایپ‌شده** — کنترل مبدأ و تعریف ساختار دادهٔ خطا برای RPC. نام افزونه به نسخهٔ oRPC وابسته است. `@orpc/server`، نسخهٔ `1.16.7`، 3,392,957 دانلود هفتگی، 5,792 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-28`. [نسخهٔ npm](https://registry.npmjs.org/%40orpc%2Fserver/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/%40orpc%2Fserver) · [GitHub](https://github.com/middleapi/orpc) [CORS در نسخهٔ ۱](https://v1.orpc.dev/docs/plugins/cors) · [خطاها](https://orpc.dev/docs/error-handling)
- **Nest CORS و فیلتر خطا** — تنظیم CORS و نقطهٔ اتصال نگاشت خطا در Nest. `@nestjs/core`، نسخهٔ `12.6.3`، انتشار این نسخه `2026-11-26`، 24,357,986 دانلود هفتگی، 77,147 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-27`. [نسخهٔ npm](https://registry.npmjs.org/%40nestjs%2Fcore/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/%40nestjs%2Fcore) · [GitHub](https://github.com/nestjs/nest) [مستندات](https://docs.nestjs.com/security/cors)
- **`hono-problem-details` و `nest-problem-details-filter`** — خروجی RFC 9457 برای REST در دو framework. نگاشت خطای تجاری و مبدأهای مجاز به قرارداد پروژه وابسته‌اند. `hono-problem-details`، نسخهٔ `0.13.0`، 23,637 دانلود هفتگی، 30 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-27`. [نسخهٔ npm](https://registry.npmjs.org/hono-problem-details/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/hono-problem-details) · [GitHub](https://github.com/paveg/hono-problem-details) `nest-problem-details-filter`، نسخهٔ `1.10.0`، 17,856 دانلود هفتگی، 57 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-09-19`. [نسخهٔ npm](https://registry.npmjs.org/nest-problem-details-filter/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/nest-problem-details-filter) · [GitHub](https://github.com/Fcmam5/nest-problem-details)

### ۲. گارد دیتابیس

- **سابقهٔ محلی** — Persian Part و رصد گارد مقصد اتصال دارند. فارالیست پیش از reset محیط را بررسی می‌کند. اسکریپت ریست Nexload e-commerce گارد مقصد مشابه ندارد. چوبینو seed زمان راه‌اندازی را با flag کنترل می‌کند. [Persian Part](../persianpartshop.ir/apps/cms/src/_seed-target.ts) · [رصد](../rasad-srm/apps/cms/scripts/dev-seed/safety.ts) · [فارالیست](../faralist.com/packages/db/src/reset.ts) · [Nexload e-commerce](../nexload-e-commerce/apps/cms/src/scripts/reset-db.ts)
- **`@testcontainers/postgresql`** — دیتابیس موقت مجزا برای تست، وابسته به محیط اجرایی کانتینر. `@testcontainers/postgresql`، نسخهٔ `12.2.2`، 6,857,752 دانلود هفتگی، 2,651 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-23`. [نسخهٔ npm](https://registry.npmjs.org/%40testcontainers%2Fpostgresql/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/%40testcontainers%2Fpostgresql) · [GitHub](https://github.com/testcontainers/testcontainers-node) [مستندات](https://node.testcontainers.org/modules/postgresql/)
- **مجوزهای PostgreSQL** — سطح دسترسی و مالکیت جدول یا schema را محدود می‌کند. تنظیم آن در خود دیتابیس است. آمار npm مستقل ندارد. [مستندات](https://www.postgresql.org/docs/current/ddl-priv.html)
- **Prisma Migrate Reset** — جریان reset محیط توسعهٔ Prisma. پروژهٔ Prismate در دمو از آن استفاده می‌کند. آمار زیر مربوط به CLI Prisma است. `prisma`، نسخهٔ `8.0.0-rc.36` (پیش‌انتشار)، برچسب `prev` روی `7.10.1`، انتشار این نسخه `2026-11-26`، 24,702,934 دانلود هفتگی، 47,747 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-28`. [نسخهٔ npm](https://registry.npmjs.org/prisma/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/prisma) · [GitHub](https://github.com/prisma/orm) [مستندات](https://www.prisma.io/docs/orm/reference/prisma-cli-reference#migrate-reset) · [دموی Prismate](../_gh-mirror/MM25Zamanian_prismate/apps/demo/package.json#L13)
- **دامنهٔ پوشش** — در منابع بررسی‌شده، گارد عمومی آماده‌ای که سیاست دلخواه محیط، میزبان و نام دیتابیس را روی اسکریپت‌های دلخواه Node/Payload اعمال کند شناسایی نشد. گاردهای محلی موجود همین بخش را در دامنهٔ پروژه پوشش می‌دهند.

### ۳. کلاینت HTTP بین سرویس‌ها

- **سابقهٔ محلی** — Persian Part و Zarbit سیگنال لغو و timeout را ترکیب می‌کنند. در چوبینو سیگنال ورودی یا timeout انتخاب می‌شود. نسخهٔ قدیمی Persian Part از Ky استفاده می‌کند. [Persian Part](../persianpartshop.ir/apps/catalog/src/lib/catalog-cms.ts#L29) · [چوبینو](../choobinooo.ir/apps/web/src/shared/lib/payload.ts#L17) · [نسخهٔ قدیمی Persian Part](../old-persianpart/apps/hami-pwa/src/controllers/request-base.ts#L38)
- **Fetch و `AbortSignal.any`** — ترکیب لغو کاربر با timeout از قابلیت‌های runtime است. در Node، `AbortSignal.any` از 18.17 و 20.3 در دسترس است. آمار npm مستقل ندارد. [مستندات Node](https://nodejs.org/api/globals.html#static-method-abortsignalanysignals)
- **Ky** — timeout هر تلاش، سقف کل انتظار، سیگنال لغو و تنظیم retry. نسخهٔ بررسی‌شده Node 22+ می‌خواهد و Bun در مستنداتش آمده است. سیاست عملیات نوشتنی و حفظ رفتار کش Next به محل مصرف وابسته‌اند. `ky`، نسخهٔ `2.2.0`، 9,762,626 دانلود هفتگی، 17,221 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-10-09`. [نسخهٔ npm](https://registry.npmjs.org/ky/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/ky) · [GitHub](https://github.com/sindresorhus/ky) [مستندات نسخه](https://github.com/sindresorhus/ky/blob/v2.2.0/readme.md#totaltimeout)

### ۴. اعتبارسنجی تصویر و پیش‌نمایش blur

- **سابقهٔ محلی** — مسیر MCP در Persian Part و پردازشگر فارالیست از Sharp استفاده می‌کنند. چوبینو قواعد upload در Payload و Plaiceholder دارد. StoryFrame پیش‌نمایش را با `cwebp` می‌سازد. [Persian Part](../persianpartshop.ir/apps/cms/src/mcp/transfers.ts#L122) · [فارالیست](../faralist.com/packages/media/src/processing.ts#L17) · [چوبینو](../choobinooo.ir/packages/core/src/collections/content/media/hooks/before-change.ts) · [StoryFrame](../story-frame/scripts/generate-blur.mjs#L31)
- **Sharp** — محدودیت پیکسل، بررسی قالب، decode و ساخت پیش‌نمایش. سقف بایت و قالب‌های پذیرفته‌شده در ورودی تعریف می‌شوند. `sharp`، نسخهٔ `0.35.5`، 161,734,608 دانلود هفتگی، 32,873 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-27`. [نسخهٔ npm](https://registry.npmjs.org/sharp/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/sharp) · [GitHub](https://github.com/lovell/sharp) [مستندات](https://sharp.pixelplumbing.com/api-constructor/)
- **`file-type`** — تشخیص امضای فایل. امضا به‌تنهایی صحت decode یا ابعاد تصویر را تأیید نمی‌کند. `file-type`، نسخهٔ `22.3.0`، 78,762,192 دانلود هفتگی، 4,343 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-14`. [نسخهٔ npm](https://registry.npmjs.org/file-type/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/file-type) · [GitHub](https://github.com/sindresorhus/file-type) [مستندات](https://github.com/sindresorhus/file-type)
- **Payload Upload** — تنظیم قواعد upload و استفاده از Sharp. در سورس نسخهٔ ۳٫۸۵، پردازش اولیه در create پیش از `beforeChange` انجام می‌شود. آمار بستهٔ Payload در ایدهٔ ۸ آمده است. [سورس create](https://github.com/payloadcms/payload/blob/v3.85.0/packages/payload/src/collections/operations/create.ts#L162) · [قواعد فایل](https://github.com/payloadcms/payload/blob/v3.85.0/packages/payload/src/uploads/checkFileRestrictions.ts#L108)
- **Plaiceholder و Next Image** — تولید و نمایش پیش‌نمایش blur. Plaiceholder در مستندات رسمی وضعیت maintenance mode دارد. آمار Next در ایدهٔ ۷ آمده است. `plaiceholder`، نسخهٔ `3.0.0`، انتشار این نسخه `2023-05-24`، 89,995 دانلود هفتگی، 2,315 ستارهٔ GitHub، آرشیوشده، آخرین push ثبت‌شده `2026-09-28`. [نسخهٔ npm](https://registry.npmjs.org/plaiceholder/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/plaiceholder) · [GitHub](https://github.com/joe-bell/plaiceholder) [وضعیت Plaiceholder](https://plaiceholder.co/docs) · [Next Image](https://nextjs.org/docs/app/api-reference/components/image#blurdataurl)

### ۵. IP معتبر و محدودیت درخواست

- **سابقهٔ محلی** — Nexload e-commerce و Zarbit محدودکنندهٔ حافظه‌ای دارند. Persian Part برای مسیر offline از قفل دیتابیس استفاده می‌کند. Mechatron محدودیت ورودی NGINX دارد. [Nexload e-commerce](../nexload-e-commerce/apps/api/src/middleware/rate-limit.ts) · [Zarbit](../zarbit/apps/server/src/platform/resilience/rpc-rate-limit.ts) · [Persian Part](../persianpartshop.ir/apps/api/src/routers/offline.ts#L19) · [Mechatron](../mechatron.ir/nginx/origin/templates/http.d/85-consultation.conf.template#L8)
- **`rate-limiter-flexible`** — شمارندهٔ مشترک روی Redis یا PostgreSQL، با کلید دلخواه و اطلاعات زمان تلاش بعدی. `rate-limiter-flexible`، نسخهٔ `11.6.1`، 4,830,216 دانلود هفتگی، 3,606 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-25`. [نسخهٔ npm](https://registry.npmjs.org/rate-limiter-flexible/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/rate-limiter-flexible) · [GitHub](https://github.com/animir/node-rate-limiter-flexible)
- **`@upstash/ratelimit`** — محدودکنندهٔ مبتنی بر Upstash Redis برای محیط‌های سازگار با آن سرویس. `@upstash/ratelimit`، نسخهٔ `2.2.3`، 3,188,089 دانلود هفتگی، 2,052 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-27`. [نسخهٔ npm](https://registry.npmjs.org/%40upstash%2Fratelimit/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/%40upstash%2Fratelimit) · [GitHub](https://github.com/upstash/ratelimit-js) [مستندات](https://upstash.com/docs/redis/sdks/ratelimit-ts/gettingstarted)
- **Better Auth Phone Number** — OTP، اتصال به ارسال‌کنندهٔ پیامک و سقف تلاش در مدل احراز هویت Better Auth. `better-auth`، نسخهٔ `1.7.28`، 19,839,595 دانلود هفتگی، 30,911 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-27`. [نسخهٔ npm](https://registry.npmjs.org/better-auth/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/better-auth) · [GitHub](https://github.com/better-auth/better-auth) [مستندات](https://better-auth.com/docs/plugins/phone-number)
- **Hono ConnInfo و NGINX** — آدرس همتای اتصال و محدودیت در سطح ورودی. اعتماد به پراکسی و کلید شمارندهٔ OTP به استقرار و قرارداد اپ وابسته‌اند. آمار Hono در ایدهٔ ۱ آمده است. [Hono ConnInfo](https://hono.dev/docs/helpers/conninfo) · [NGINX](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html)

### ۶. جست‌وجوی فارسی در SQL

- **سابقهٔ محلی** — Persian Part در یک مسیر SQL معادل‌سازی نویسه‌ها و در مسیر مجاور escape دارد. چوبینو و Nexload e-commerce از عملگرهای Payload استفاده می‌کنند. Faralist Catalog نرمال‌سازی سمت کاربر دارد. [SQL در Persian Part](../persianpartshop.ir/apps/cms/src/modules/catalog/catalog-query-sql.ts#L19) · [چوبینو](../choobinooo.ir/apps/api/src/rpc/services/catalog.service.ts#L131) · [Nexload e-commerce](../nexload-e-commerce/apps/cms/src/modules/catalog/catalog.operations.ts#L313) · [Faralist Catalog](../faralist-catalog/src/features/catalog/catalog-filters.ts#L9)
- **`@nexload-sdk/persian/text` و PostgreSQL** — `toSearchKey` برای نرمال‌سازی حروف، ارقام و فاصله. `LIKE … ESCAPE` برای معنای لفظی علائم. `pg_trgm` برای شاخص جست‌وجوی زیررشته. زیرمسیر `/text` و افزونهٔ Postgres آمار npm مستقل ندارند. [کد SDK](packages/persian/src/text/index.ts#L30) · [LIKE](https://www.postgresql.org/docs/18/functions-matching.html) · [pg_trgm](https://www.postgresql.org/docs/18/pgtrgm.html)
- **Persian Tools** — تبدیل حروف و ارقام از APIهای مجزا. ترکیب قواعد نرمال‌سازی و escape، کلید ذخیره‌شده و backfill جزو قرارداد هر پروژه‌اند. `@persian-tools/persian-tools`، نسخهٔ `4.0.4`، انتشار این نسخه `2025-09-30`، 4,106 دانلود هفتگی، آمار GitHub در دسترس نبود (مخزن اعلام‌شده پاسخ ۴۰۴ داد). [نسخهٔ npm](https://registry.npmjs.org/%40persian-tools%2Fpersian-tools/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/%40persian-tools%2Fpersian-tools) · [GitHub](https://github.com/persian-tools/persian-tools) [مستندات تبدیل نویسه](https://persian-tools.usestrict.dev/utilities/text/persian-chars)
- **Elasticsearch Persian analyzer** — تحلیل‌گر زبان فارسی در موتور جست‌وجوی Elasticsearch. اجرا و همگام‌سازی داده به زیرساخت جدا وابسته‌اند. خود تحلیل‌گر بستهٔ npm مستقل ندارد. [مستندات](https://www.elastic.co/docs/reference/text-analysis/analysis-lang-analyzer#persian-analyzer)

### ۷. Sitemap کامل

- **سابقهٔ محلی** — چوبینو همهٔ داده‌های واجد شرایط را از Payload می‌خواند. Nexload e-commerce صفحه‌ها را دسته‌ای می‌گیرد. بلاگ Fara List Landing از سقف ۵۰ و زمان ساخت پاسخ برای تاریخ استفاده می‌کند. PilotStudio از `next-sitemap` استفاده می‌کند. [چوبینو](../choobinooo.ir/apps/web/src/shared/read-models/catalog-read-model.server.ts#L207) · [Nexload e-commerce](../nexload-e-commerce/apps/web/src/app/sitemap.ts#L22) · [Fara List Landing](../fara-list-landing/src/lib/payload/blogs.ts#L67) · [PilotStudio](../_gh-mirror/gecut_pilotstudio.org/next-sitemap.config.js)
- **Next.js MetadataRoute** — تولید sitemap در App Router و تقسیم خروجی با `generateSitemaps`. `next`، نسخهٔ `16.4.6`، 88,422,566 دانلود هفتگی، 143,744 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-28`. [نسخهٔ npm](https://registry.npmjs.org/next/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/next) · [GitHub](https://github.com/vercel/next.js) [مستندات](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap)
- **`next-sitemap`** — تولید فایل در build، robots و index، به‌همراه گزینه‌های مسیر پویا. `next-sitemap`، نسخهٔ `4.2.3`، انتشار این نسخه `2023-09-06`، 833,535 دانلود هفتگی، 3,750 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-05-13`. [نسخهٔ npm](https://registry.npmjs.org/next-sitemap/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/next-sitemap) · [GitHub](https://github.com/iamvishnusankar/next-sitemap)
- **Payload pagination** — پیمایش منبع CMS با متادیتای صفحه. حذف URLهای نامعتبر، منبع تاریخ و رفتار هنگام خرابی داده به سایت وابسته‌اند. آمار Payload در ایدهٔ ۸ آمده است. [مستندات](https://payloadcms.com/docs/queries/pagination) · [قواعد sitemap گوگل](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)

### ۸. قرارداد صفحه‌بندی

- **سابقهٔ محلی** — Persian Part و Cloud App ورودی را با Zod به عدد تبدیل می‌کنند و تعداد کل نامنفی دارند. فارالیست ورودی عددی و متادیتای آزادتر دارد. چوبینو و Nexload e-commerce قراردادهای مبتنی بر Payload هم دارند. [Persian Part](../persianpartshop.ir/packages/contract/src/common.ts#L19) · [Cloud App](../cloud-app/packages/contracts/src/common/pagination.ts#L3) · [فارالیست](../faralist.com/packages/contracts/src/common/pagination.ts#L3)
- **Payload** — ورودی `page` و `limit` و متادیتای شمارش، صفحهٔ بعد و تعداد صفحه‌ها. `payload`، نسخهٔ `3.94.2`، 1,448,072 دانلود هفتگی، 46,040 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-28`. [نسخهٔ npm](https://registry.npmjs.org/payload/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/payload) · [GitHub](https://github.com/payloadcms/payload) [مستندات](https://payloadcms.com/docs/queries/pagination)
- **Zod** — تبدیل و اعتبارسنجی ورودی صفحه و تعریف متادیتای پاسخ. `zod`، نسخهٔ `4.6.7`، انتشار این نسخه `2026-10-12`، 450,987,513 دانلود هفتگی، 44,471 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-22`. [نسخهٔ npm](https://registry.npmjs.org/zod/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/zod) · [GitHub](https://github.com/colinhacks/zod) [مستندات](https://zod.dev/api#coercion)
- **Drizzle ORM** — `limit`، `offset` و شمارش برای API سفارشی. رفتار مقدار خالی، مقدار خارج سقف و transport در قرارداد API تعیین می‌شود. `drizzle-orm`، نسخهٔ `0.45.4`، 46,667,458 دانلود هفتگی، 36,421 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-25`. [نسخهٔ npm](https://registry.npmjs.org/drizzle-orm/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/drizzle-orm) · [GitHub](https://github.com/drizzle-team/drizzle-orm) [مستندات](https://orm.drizzle.team/docs/guides/limit-offset-pagination)

### ۹. بازیابی پیش‌نویس مرورگر

- **سابقهٔ محلی** — چوبینو پیش‌نویس نسخه‌دار دارد و در خطای نوشتن نسخهٔ قبلی را حذف می‌کند. Gecut کدک نسخه‌دار دارد. Persian Part آخرین ذخیرهٔ سالم و وضعیت ذخیره را نگه می‌دارد و برای storage آفلاین از `idb-keyval` هم استفاده می‌کند. [چوبینو](../choobinooo.ir/apps/web/src/modules/custom-order/hooks/use-custom-order.ts#L542) · [Gecut](../calc.gecut.ir/src/components/estimator/estimator-app.tsx#L46) · [Persian Part](../persianpartshop.ir/apps/web/src/lib/drafts.ts#L5)
- **Zustand persist** — state نسخه‌دار، مهاجرت و storage سفارشی. نمایش خطای ذخیره به UI مصرف‌کننده وابسته است. `zustand`، نسخهٔ `5.1.0`، 91,843,156 دانلود هفتگی، 59,036 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-23`. [نسخهٔ npm](https://registry.npmjs.org/zustand/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/zustand) · [GitHub](https://github.com/pmndrs/zustand) [مستندات](https://zustand.docs.pmnd.rs/reference/middlewares/persist)
- **`idb-keyval`** — ذخیرهٔ غیرهمزمان روی IndexedDB. نسخه‌بندی، اعتبارسنجی و وضعیت قابل‌نمایش را قرارداد فرم تعیین می‌کند. `idb-keyval`، نسخهٔ `6.3.0`، 15,933,454 دانلود هفتگی، 3,261 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-07-08`. [نسخهٔ npm](https://registry.npmjs.org/idb-keyval/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/idb-keyval) · [GitHub](https://github.com/jakearchibald/idb-keyval)
- **`react-hook-form-persist`** — ذخیرهٔ پایه برای React Hook Form. قابلیت‌های `onStorageError` و `deserialize` در انتشار ۳٫۰٫۰ موجود نیستند. `react-hook-form-persist`، نسخهٔ `3.0.0`، انتشار این نسخه `2022-05-15`، 47,010 دانلود هفتگی، 184 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-10-06`. [نسخهٔ npm](https://registry.npmjs.org/react-hook-form-persist/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/react-hook-form-persist) · [GitHub](https://github.com/tiaanduplessis/react-hook-form-persist)

### ۱۰. اجرای اثر بیرونی پس از ثبت موفق

- **سابقهٔ محلی** — Nexload e-commerce رویداد سفارش و کش را در outbox تراکنشی ثبت می‌کند. فارالیست outbox و BullMQ دارد. صف SMS در Persian Part گزینهٔ `req` دارد و بعضی hookهای تجاری بدون آن enqueue می‌کنند. رصد از Payload Jobs استفاده می‌کند. [ثبت سفارش](../nexload-e-commerce/apps/cms/src/modules/orders/order.operations.ts#L128) · [فارالیست](../faralist.com/apps/worker/src/jobs/outbox.job.ts) · [صف Persian Part](../persianpartshop.ir/apps/cms/src/modules/sms/queue-service.ts#L29) · [رصد](../rasad-srm/apps/cms/src/domain/invitations/invitation-service.ts#L424)
- **Payload Jobs** — enqueue با `req` در مسیر استاندارد صف نسخه‌های بررسی‌شدهٔ ۳٫۸۶ و ۳٫۹۰٫۲ به ایجاد job منتقل می‌شود. جزئیات adapter و گزینه‌های خاص صف روی رفتار تراکنش اثر دارند. آمار Payload در ایدهٔ ۸ آمده است. [Jobs](https://payloadcms.com/docs/jobs-queue/jobs) · [Transactions](https://payloadcms.com/docs/database/transactions)
- **Graphile Worker** — ثبت job از SQL در همان تراکنش PostgreSQL و پردازش پایدار توسط worker. `graphile-worker`، نسخهٔ `0.18.0`، 1,472,257 دانلود هفتگی، 2,455 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-25`. [نسخهٔ npm](https://registry.npmjs.org/graphile-worker/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/graphile-worker) · [GitHub](https://github.com/graphile/worker) [مستندات](https://worker.graphile.org/docs/sql-add-job)
- **BullMQ و outbox محلی** — BullMQ پردازش Redis را پوشش می‌دهد. در فارالیست، outbox دیتابیس وظیفهٔ ثبت رویداد در کنار تغییر داده را دارد. `bullmq`، نسخهٔ `6.7.10`، 13,360,479 دانلود هفتگی، 9,637 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-11-28`. [نسخهٔ npm](https://registry.npmjs.org/bullmq/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/bullmq) · [GitHub](https://github.com/taskforcesh/bullmq)
- **تفاوت قراردادها** — طرح موجود revalidate پایان تراکنش را تشخیص می‌دهد و بعد از rollback هم می‌تواند ارسال کند. پیامک، کش و رویداد پایدار ممکن است ضمانت‌های تحویل متفاوتی نیاز داشته باشند. [طرح revalidate](docs/superpowers/specs/2026-11-26-payload-revalidate-design.md#L224)

### ۱۱. JSON-LD امن

- **سابقهٔ محلی** — چوبینو، Gecut و Farsrail صریحاً escape می‌کنند. لندینگ‌های فارالیست نمونهٔ stringify خام دارند. [چوبینو](../choobinooo.ir/apps/web/src/shared/lib/structured-data.ts#L319) · [Gecut](../_gh-mirror/gecut_gecut.ir/src/components/seo/json-ld.tsx#L10) · [Farsrail](../_gh-mirror/gecut_farsrail.com/src/components/structured-data.tsx#L227) · [Faralist Landing](../faralist-landing/app/layout.tsx#L134)
- **الگوی Next.js** — escape نویسهٔ `<` در JSON هنگام رندر تگ script. آمار Next در ایدهٔ ۷ آمده است. [مستندات](https://nextjs.org/docs/app/guides/json-ld)
- **`serialize-javascript`** — serializer عمومی با حالت `isJSON` برای دادهٔ JSON. `serialize-javascript`، نسخهٔ `7.1.4`، 57,459,457 دانلود هفتگی، 2,925 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-10-26`. [نسخهٔ npm](https://registry.npmjs.org/serialize-javascript/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/serialize-javascript) · [GitHub](https://github.com/yahoo/serialize-javascript) [مستندات](https://github.com/yahoo/serialize-javascript#optionsisjson)
- **`next-seo`** — کامپوننت JSON-LD آماده. در نسخهٔ ۷٫۳٫۰ escape روی الگوهای مشخص script یا comment اعمال می‌شود. دستور مستند Next همهٔ `<`ها را escape می‌کند. `next-seo`، نسخهٔ `7.3.0`، 624,629 دانلود هفتگی، 8,546 ستارهٔ GitHub، آرشیونشده، آخرین push ثبت‌شده `2026-07-29`. [نسخهٔ npm](https://registry.npmjs.org/next-seo/latest) · [دانلود](https://api.npmjs.org/downloads/point/2026-11-20:2026-11-26/next-seo) · [GitHub](https://github.com/garmeeh/next-seo)

### ۱۲. جلوگیری از حذف رکوردِ دارای وابستگی

- **سابقهٔ محلی** — Persian Part قیود FK را تنظیم و خطای `23503` حذف را به `409` نگاشت می‌کند. فارالیست برای چند رابطه `restrict` دارد. Nexload e-commerce بعضی حذف‌های تخفیف را در hook بررسی می‌کند. [قیدهای Persian Part](../persianpartshop.ir/apps/cms/src/lib/restrict-foreign-keys.ts#L5) · [نگاشت خطا](../persianpartshop.ir/apps/cms/src/lib/validation.ts#L25) · [فارالیست](../faralist.com/packages/db/src/schema/billing.ts#L44) · [Nexload e-commerce](../nexload-e-commerce/apps/cms/src/modules/checkout/discount-category.collection.ts#L24)
- **PostgreSQL FK و Drizzle** — `ON DELETE RESTRICT` یا قواعد تعریف‌شده برای رابطه. `23503` کد عمومی نقض FK است. آمار Drizzle در ایدهٔ ۸ آمده است. PostgreSQL برای این قابلیت بستهٔ npm مستقل ندارد. [قواعد FK](https://www.postgresql.org/docs/current/ddl-constraints.html#DDL-CONSTRAINTS-FK) · [کد خطا](https://www.postgresql.org/docs/current/errcodes-appendix.html)
- **Payload Postgres و `afterError`** — نقطهٔ اتصال برای schema/migration و تبدیل خطای رابطهٔ مرتبط به پیام API. سیاست cascade و متن پیام به رابطهٔ پروژه وابسته‌اند. آمار Payload در ایدهٔ ۸ آمده است. [Payload Postgres](https://payloadcms.com/docs/database/postgres) · [Payload hooks](https://payloadcms.com/docs/hooks/collections#aftererror)
