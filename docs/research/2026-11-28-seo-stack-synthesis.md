# ترکیب قابلیت‌های SEO وردپرس با Nexload

تاریخ بررسی: ۲۰۲۶-۱۱-۲۸. وضعیت: تحقیق و پیشنهاد؛ هیچ قابلیت یا پکیج تازه‌ای پیاده‌سازی نشده است.

گزارش مکمل: [مقایسهٔ پلاگین‌ها و منابع رسمی](2026-11-28-wordpress-seo-capabilities.md).

## نتیجهٔ عملی

پیشنهاد: قابلیت‌ها را در سه مسئولیت روشن ترکیب کنیم: مدیریت در Payload، خروجی واقعی در Next.js، و بررسی‌های سنگین در worker. از پلاگین رسمی SEO و Redirects استفاده کنیم و فقط خلأهای تکرارشونده را بسازیم. این پیشنهاد حاصل تحلیل است، نه معماری تأییدشده یا نتیجهٔ benchmark.

## آنچه واقعاً در مخزن داریم

| شاهد | وضعیت و اثر بر تصمیم |
|---|---|
| [هدف پروژه](../README.md) | ساخت پایهٔ تکرارپذیر Payload + Next برای فروشگاه ایرانی؛ تنظیمات مشتری در global؛ استخراج SDK بعد از تکرار در دو یا سه پروژه |
| [مرز سرویس‌ها](../architecture/SERVICE-BOUNDARIES.md) | فقط CMS به DB و Payload Local API وصل می‌شود؛ Next دادهٔ عمومی را با HTTP می‌خواند؛ فرمان‌های کسب‌وکار از BFF عبور می‌کنند |
| [preset: سورس](../../packages/payload-preset/src/index.ts)، [exports](../../packages/payload-preset/package.json)، [README](../../packages/payload-preset/README.md) | preset شامل Persian/logger/fields/audit است؛ SEO ندارد. فعال‌سازی ترجمهٔ فارسی پنل، معادل چندزبانه‌کردن محتوا نیست |
| [fields: سورس](../../packages/payload-fields/src/index.ts)، [exports](../../packages/payload-fields/package.json)، [راهنما](../../packages/payload-fields/README.md) | slug یونیک Unicode و money با واحد صریح موجودند؛ مدیریت canonical یا redirect از این‌ها نتیجه نمی‌شود |
| [editor: سورس](../../packages/payload-editor/src/index.ts)، [exports](../../packages/payload-editor/package.json)، [راهنما](../../packages/payload-editor/README.md) | پیکربندی Lexical موجود است؛ تحلیل SEO، استخراج graph لینک‌ها و کمک‌نویس وجود ندارند |
| [persian: سورس متن](../../packages/persian/src/text/index.ts)، [exports](../../packages/persian/package.json) | نرمال‌سازی حروف/ارقام پایهٔ تحلیل فارسی است؛ stemmer و موتور ارزیابی کیفیت محسوب نمی‌شود |
| [طراحی revalidate](../superpowers/specs/2026-11-26-payload-revalidate-design.md) | پیش‌نویس طراحی است؛ وابستگی نصب‌شدنی فرض نشود. انتقال invalidation بعد از commit و پوشش old slug اهمیت دارد |
| [apps/web](../../apps/web/package.json) | playground با Vite؛ storefront واقعی Next در این مخزن وجود ندارد |

enola پیش از بررسی ساختار اجرا شد. گزارش آن یک چرخهٔ موجود نشان داد؛ این کار فقط مستندات اضافه می‌کند. از این مشاهده، سلامت یا خرابی رفتار SEO نتیجه نمی‌گیریم.

## تبدیل قابلیت‌ها به اجزای این استک

تمام موارد ستون «کار لازم» پیشنهاد هستند.

| قابلیت | پایهٔ قابل استفاده | کار لازم و محل مالکیت |
|---|---|---|
| عنوان، description، تصویر و پیش‌نمایش | پلاگین رسمی `@payloadcms/plugin-seo` | CMS: افزودن به collectionهای انتخابی؛ حفظ meta موجود؛ Next: تبدیل داده به `generateMetadata` |
| قالب عنوان و پیش‌فرض‌ها | callbackهای تولید متادیتای پلاگین | global تنظیمات سایت؛ تقدم override سند بر قالب collection و پیش‌فرض سایت |
| canonical، index/noindex، OG و social | Metadata API در Next | CMS: فیلدهای تکمیلی؛ Next: تنها یک تولیدکنندهٔ خروجی؛ URL مطلق و host معتبر |
| sitemap و robots.txt | `sitemap.ts`، `generateSitemaps` و `robots.ts` | Next: URLهای منتشرشده، canonical و قابل‌ایندکس؛ صفحه‌بندی queryها، chunk و cache؛ حذف draft/حذف‌شده/redirect |
| schema و breadcrumb | JSON-LD سروری؛ دادهٔ ساختاریافتهٔ محصول | تولید از محصول/دسته/کسب‌وکار واقعی؛ شناسهٔ پایدار `@id`؛ builderهای مشخص به‌جای JSON آزاد برای همهٔ مدیران |
| redirect و تغییر slug | پلاگین رسمی `@payloadcms/plugin-redirects` | CMS ذخیره می‌کند؛ Next وضعیت HTTP را اجرا می‌کند. ثبت خودکار old→new جدا لازم است؛ منع loop، chain و مقصد نامعتبر |
| چندزبانه | localization محتوا + Metadata alternates | canonical مستقل هر زبان؛ hreflang متقابل فقط برای ترجمهٔ منتشرشده؛ غیرفعال‌کردن fallback برای استخراج فهرست ترجمه‌های واقعی |
| تحلیل محتوا | custom UI در Payload و دادهٔ Lexical | استخراج heading/link/image/text از محتوای نهایی و blockها؛ بررسی alt، لینک، عنوان تکراری؛ هشدار قابل‌توضیح |
| پیشنهاد لینک داخلی | رابطهٔ اسناد و index متن | worker پیشنهاد می‌سازد؛ نویسنده تأیید می‌کند؛ درج لینک خودکار پیش‌فرض نباشد |
| 404 و لینک شکسته | رویداد واقعی وب + crawler محدود | تجمیع شمارنده با retention؛ crawl در job، نه هنگام خواندن صفحه یا ذخیرهٔ هر سند |
| Search Console | API رسمی Search Analytics | اتصال با دسترسی مجاز، sync زمان‌بندی‌شده و نمایش freshness؛ rank tracker کامل یا گزارش backlink فرض نشود |
| AI | callback تولید + job اختیاری | فقط پیشنهاد عنوان/خلاصه/alt؛ تأیید انسانی، سقف هزینه؛ انتشار یا تغییر canonical خودکار نباشد |

پایهٔ جدول: [Payload SEO](https://payloadcms.com/docs/plugins/seo)، [Payload Redirects](https://payloadcms.com/docs/plugins/redirects)، [Next Metadata](https://nextjs.org/docs/app/api-reference/functions/generate-metadata)، [Next sitemap](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap)، [Next robots](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/robots)، [Next JSON-LD](https://nextjs.org/docs/app/guides/json-ld)، [Google hreflang](https://developers.google.com/search/docs/specialty/international/localized-versions)، [Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query). تفکیک مسئولیت و سیاست‌های پیشنهادی جدول، تحلیل این گزارش‌اند؛ قابلیت پیش‌فرض کتابخانه‌ها نیستند.

## محدودیت‌هایی که تقلید فهرست قابلیت‌ها پنهان می‌کند

- canonical یک سیگنال است، نه فرمان قطعی. redirect، canonical، sitemap و لینک‌های داخلی باید یک مقصد را تقویت کنند. [Google canonical](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)
- robots.txt جلوی crawl را می‌گیرد؛ حذف قطعی از نتایج نیست. اگر صفحه را برای crawl مسدود کنیم، crawler ممکن است noindex آن را نبیند. [Google robots](https://developers.google.com/search/docs/crawling-indexing/robots/intro)
- Google Indexing API برای `JobPosting` یا `BroadcastEvent` داخل `VideoObject` است؛ مسیر عمومی ایندکس فوری محصول نیست. [محدودیت رسمی](https://developers.google.com/search/apis/indexing-api/v3/using-api)
- Google در ۲۰۲۶ نمایش FAQ rich result را متوقف کرده است. داشتن FAQ schema در پلاگین، مزیت نمایشی فعلی را ثابت نمی‌کند. [تغییرات رسمی](https://developers.google.com/search/updates)
- برای حضور در AI Overviews/AI Mode، گوگل فایل یا schema ویژه لازم نمی‌داند. llms.txt را الزام SEO گوگل نگذاریم. این حکم به همهٔ موتورهای AI تعمیم داده نمی‌شود. [Google AI features](https://developers.google.com/search/docs/appearance/ai-features)
- ProductGroup برای بیان variationها وجود دارد؛ مقدار قیمت، موجودی و URL باید با مدل واقعی محصول هماهنگ باشد. [Product variants](https://developers.google.com/search/docs/appearance/structured-data/product-variants)
- قیمت Merchant Listing به currency با قالب ISO 4217 نیاز دارد. تبدیل واحد داخلی باید صریح باشد؛ `IRT` داخلی را بدون نگاشت معتبر به خروجی نفرستیم. تضمین نمایش Shopping یا دسترسی منطقه‌ای از schema نتیجه نمی‌شود. [Merchant Listing](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing)
- فیلترهای فروشگاه می‌توانند فضای URL تقریباً نامحدود بسازند. سیاست crawl باید جدا از سیاست index طراحی شود. [راهنمای faceted navigation](https://developers.google.com/crawling/docs/faceted-navigation)
- Search Analytics همهٔ ردیف‌ها را تضمین نمی‌کند و عمدتاً ردیف‌های برتر را برمی‌گرداند. داشبورد داخلی باید این محدودیت را نمایش دهد. [API query](https://developers.google.com/webmaster-tools/v1/searchanalytics/query)

## Brainstorming: سه سازوکار مستقل، پیش از انتخاب

هدف ثابت: امکانات مدیریتی نزدیک به پلاگین‌های محبوب، با خروجی صحیح و هزینهٔ خواندن پایین. فرض مشترک: پروژهٔ مصرف‌کننده همان استک سه‌سرویسی مستندشده را دارد؛ استقرار واقعی باید جدا بررسی شود.

| ایده | سازوکار | فرض و مزیت ویژه |
|---|---|---|
| A — مشتق‌سازی هنگام رندر | CMS داده و override نگه می‌دارد؛ Next با توابع خالص metadata/schema/sitemap می‌سازد و cache می‌کند | قرارداد HTTP پایدار؛ تغییر renderer بدون مهاجرت snapshot؛ کمینهٔ دادهٔ مشتق‌شده |
| B — snapshot هنگام انتشار | پس از commit انتشار، job خروجی SEO و manifest URL را نسخه‌بندی می‌کند؛ Next نسخهٔ آماده می‌خواند | اجرای قابل‌اعتماد job و کنترل version؛ خروجی قابل‌ممیزی و بازتولید؛ امکان توقف انتشار خروجی نامعتبر |
| C — ممیزی خروجی زنده | خروجی بومی Next پایه است؛ crawler دوره‌ای HTML نهایی، status، canonical و لینک‌ها را می‌سنجد و issue می‌سازد | دسترسی به origin عمومی و بودجهٔ crawl؛ یافتن خطاهایی که دادهٔ CMS به‌تنهایی نشان نمی‌دهد |

این سه گزینه صرفاً نام کتابخانه‌های مختلف نیستند: محل کنترل و زمان اجرا به‌ترتیب request، publish و مشاهدهٔ خروجی زنده است. هیچ‌یک به‌خودی‌خود رتبهٔ گوگل را تضمین نمی‌کند.

## ارزیابی جداگانه و ترکیب پیشنهادی

پیشنهاد آغاز: A برای خروجی، C به‌صورت محدود برای ممیزی. B زمانی دوباره بررسی شود که اندازهٔ سایت یا نیاز به تأیید خروجی، تولید snapshot را توجیه کند. اعداد latency یا صرفه‌جویی ادعا نمی‌شوند؛ benchmark انجام نشده است.

علت انتخاب: A با APIهای موجود Next و مرز دادهٔ فعلی سازگار است و ذخیرهٔ مشتق‌شدهٔ جدا نمی‌خواهد. C خروجی واقعی را می‌بیند. B به همگام‌سازی نسخه، replay، پاک‌سازی snapshot و بازیابی job وابسته است؛ این نیاز هنوز در دو یا سه پروژه برای SEO اثبات نشده است.

مرزهای پیشنهادی:

1. **Payload مالک داده:** پلاگین‌های رسمی + global `seo-settings` برای هویت کسب‌وکار، قالب‌ها و social defaults؛ override سند در همان سند. URL و schema typeهای مجاز را توسعه‌دهنده تعیین کند.
2. **Next مالک پاسخ:** metadata، JSON-LD امن، status، redirect، robots و sitemap. Next هرگز برای این کار Payload یا DB را initialize نکند؛ DTO عمومی از HTTP کافی است.
3. **Worker مالک تحلیل:** استخراج لینک، audit، همگام‌سازی Search Console و پیشنهاد AI. نتیجهٔ تحلیل با نسخهٔ محتوا ذخیره شود تا نتیجهٔ قدیمی روی ویرایش جدید ننشیند.
4. **استخراج تدریجی SDK:** ابتدا یک مصرف‌کنندهٔ واقعی؛ بعد از شواهد تکرار، نام‌های احتمالی `@nexload-sdk/payload-seo` برای CMS و `@nexload-sdk/seo/next` برای Next. این نام‌ها اکنون API یا پکیج موجود نیستند. preset فقط wiring کند؛ مالک فیلدها یا منطق SEO نشود.

مهم‌ترین شکست‌های احتمالی: cache قدیمی پس از unpublish؛ schema با قیمت قدیمی؛ redirect loop؛ دو canonical از دو renderer؛ ترجمهٔ fallback با URL جعلی. راه کاهش: یک resolver URL، سیاست انتشار مشترک، invalidation بعد از commit، و ممیزی HTML واقعی. وابستگی durable به outbox تنها وقتی لازم است که delivery تضمینی جزو نیاز باشد؛ طراحی فعلی revalidate چنین تضمینی نمی‌دهد.

## فرصت‌های متمایز برای فارسی و فروشگاه

- تحلیل فارسی را با نرمال‌سازی «ی/ي»، «ک/ك»، ارقام و نیم‌فاصله بسازیم؛ متن اصلی را تغییر ندهیم. کیفیت واژه‌شناسی و خوانایی نیازمند نمونه‌های فارسی و ارزیابی انسانی است. ادعای «اولین پشتیبانی فارسی» نکنیم؛ Yoast هم پشتیبانی فارسی دارد؛ جزئیات در گزارش مقایسه آمده است.
- قیمت نمایشی و schema از یک مبلغ با واحد صریح مشتق شوند. تست نمونه باید اختلاف ریال/تومان/هزار تومان را بگیرد.
- صفحه‌های دسته و landingهای فیلتر ارزشمند، انتخابی و دارای محتوای مستقل باشند. sort، tracking و ترکیب‌های بی‌ارزش سیاست مشخص داشته باشند؛ همهٔ paginationها کورکورانه canonical صفحهٔ اول نشوند.
- ناموجود موقت، حذف دائمی و جایگزینی محصول سه وضعیت تجاری متفاوت‌اند؛ تصمیم redirect یا حذف را بر اساس آن‌ها بگیریم، نه یک checkbox «SEO». هیچ 404 را خودکار به خانه نفرستیم.
- امتیاز واحد SEO را با issueهای روشن عوض کنیم: «ترجمه منتشر نشده»، «canonical به redirect می‌رود»، «قیمت schema ناسازگار است». فرض برتری این UX باید در مصرف‌کننده آزمایش شود.

## ترتیب تحویل پیشنهادی و معیار پذیرش

| مرحله | دامنه | شاهد پذیرش |
|---|---|---|
| ۱: پایهٔ قابل‌ایندکس | metadata، URL resolver، robots، sitemap، schema پایه، redirect و global | HTML نهایی فقط یک canonical دارد؛ draft/private در feed نیست؛ redirect status واقعی دارد؛ URLهای فارسی round-trip می‌شوند |
| ۲: فروشگاه و زبان | Product/Offer/variation، دسته‌ها، hreflang و freshness | قیمت/موجودی HTML و schema هم‌خوان‌اند؛ تغییر slug و unpublish مقصد و feed قدیمی را پاک می‌کند؛ hreflang متقابل است |
| ۳: ابزار نویسنده | تحلیل فارسی، duplicate metadata، لینک داخلی و bulk edit | هر هشدار دلیل و محل مشخص دارد؛ نمونهٔ فارسی توسط انسان بررسی شده؛ job قدیمی خروجی جدید را overwrite نمی‌کند |
| ۴: پایش | 404، crawler، Search Console؛ AI اختیاری | jobها محدود و قابل retry هستند؛ freshness گزارش روشن است؛ درخواست صفحه تحلیل سنگین یا سرویس AI اجرا نمی‌کند |

پیش از استخراج package باید تکرار واقعی در دو یا سه پروژه مستند شود. این تحقیق جای آن شاهد را نمی‌گیرد. Build و تست runtime به این تغییر مستنداتی مربوط نیستند؛ هیچ کد اجرایی تغییر نکرده است.
