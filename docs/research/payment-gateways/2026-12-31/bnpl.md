# سند نهایی: پرداخت اقساطی با Digipay، SnappPay، TorobPay و SalamPay

**تاریخ:** 2026-12-31. **مبنا:** مستندات، کد provider و کتابخانه‌های third-party.
**محدودیت اصلی:** هیچ payment API صدا زده نشد و هیچ credential‌ای استفاده نشد؛ هیچ رفتاری روی سیستم زنده تأیید نشده است.
**ساختار:** بخش‌های 1 تا 9 تحلیل و تصمیم‌ها (فارسی)؛ پیوست A تا D مشخصات کامل هر provider (انگلیسی: operations، code map، سناریوها، facts، open items، منابع).

---

## 1. نتیجه

| Provider | Verdict | Access | Critical facts (CONFIRMED) | شرط اصلی پیش از go-live |
|---|---|---|---|---|
| SnappPay | READY WITH LIMITS | PUBLIC | 35 (11) | IP ثابت در allow-list و demo review |
| Digipay | READY WITH LIMITS | PUBLIC | 66 (27) | ذخیره‌ی `trackingCode` و `type` از callback |
| TorobPay | READY WITH LIMITS + **مانع B1** | PUBLIC | 32 (8) | رفع B1 (بخش 2) |
| SalamPay | **BLOCKED** | PRIVATE | 20 (0) | مستند رسمی یا تأیید SalamPay |

**یافته‌های اصلی**

1. **Surcharge برای هیچ‌کدام استفاده نشود:** SnappPay آن را ممنوع کرده، Digipay قاعده‌ی برابری قیمت نقد و اعتبار دارد، plugin خود TorobPay آن را حذف می‌کند و برای SalamPay نامشخص است.
2. **Interface فعلی consumer کافی نیست** (بخش 3).
3. **SnappPay و TorobPay مسیرها و envelope یکسان دارند:** یک core مشترک کافی است (بخش 5).
4. **فقط Digipay** با داده‌ی زمان create قابل استعلام نیست.
5. **Refund در Digipay و SalamPay غیرهمزمان است** و «۵ تلاش در ۱۵ دقیقه» کافی نیست.

### مقایسه

| | Digipay | SnappPay | TorobPay | SalamPay (UNVERIFIED) |
|---|---|---|---|---|
| Auth | OAuth password + Basic | OAuth password + Basic | OAuth password + Basic | `X-Client-Secret` ثابت |
| Eligibility | ندارد | با amount | با amount | ندارد |
| تأیید پرداخت | `verify` | `verify` → `settle` → `status` | `verify` → `settle` → `status` | فقط inquiry |
| استعلام بدون callback | **خیر** | بله (`paymentToken`) | بله (`paymentToken`) | بله (`reference_id`) |
| اثبات مبلغ | `verify.amount` | `status.amount` | `status.amount` | `inquiry.amount` |
| مهلت | verify تا 3 دقیقه؛ وگرنه auto-reverse | مهلت verify مستند نیست | 15 دقیقه صفحه، 10 دقیقه درگاه، 10 دقیقه verify | انقضای session |
| Callback گم‌شده | فروش از دست می‌رود؛ پول برمی‌گردد | همان (job عمداً verify نمی‌زند) | قابل بازیابی با job | قابل بازیابی |
| Full refund | refund (async) | `cancel` | `cancel` | refund (async) |
| Partial refund | مبلغ برگشتی | total جدید + cart | total جدید + cart | مبلغ برگشتی |
| Delivery report | دارد (type 5 و 13) | ندارد | ندارد | ندارد |
| Mobile | الزامی | الزامی | B1 | اختیاری |
| محدوده‌ی مبلغ (IRR) | مستند نیست | با eligibility | 200,000 تا 1,000,000,000 | بیش از 1,000 |
| محیط تست | host آن در plugin هست؛ روند دسترسی مستند نیست | stage توسط SnappPay | مستند نیست | ندارد |

---

## 2. مانع B1 در TorobPay: داده‌ی الزامی که سامانه‌ی شما ندارد

### 2.1 مسئله

`POST https://cpg.torobpay.com/api/online/payment/v1/token` (ساخت پرداخت) طبق مستند رسمی v1.3.31، صفحه‌های 13 تا 15، این‌ها را **الزامی** می‌داند:

| Field | معنی | در payment data شما |
|---|---|---|
| `address` | آدرس checkout | ندارد |
| `postalCode` | کدپستی checkout | ندارد |
| `customer_full_name` | نام کامل مشتری | ندارد |
| `city`، `province` | شهر و استان checkout | ندارد |
| `registration_phone_number` | موبایلِ ثبت‌نام مشتری در فروشگاه شما | ندارد (شاید از account قابل استخراج) |
| `cartList[].cartItems[].category` | دسته‌ی کالا | ندارد (item فقط `id`، `title`، `quantity`، `unitPrice`) |

### 2.2 شواهد

| منبع | رفتار واقعی | وزن |
|---|---|---|
| مستند TorobPay | همه الزامی؛ همین شش فیلد مشتری در `update` **اختیاری** | رسمی |
| plugin رسمی 4.9.4، `class-torobpay-api.php` (خط 336 تا 358) و `torobpay-utils.php` (`torobpay_token_phone_fields`) | `registration_phone_number` فقط از حساب Digits، وگرنه `""`؛ نام، استان، شهر، آدرس و کدپستی از order، وگرنه `""`؛ `category` در نبود دسته `null` | قوی ولی غیرمستقیم |
| shetabit/multipay | فقط اگر caller بدهد می‌فرستد (در comment خود آن‌ها را برای purchase الزامی خوانده)؛ `category` را از caller می‌گیرد | متوسط |
| amiranmanesh/payvand | هیچ‌کدام از شش فیلد؛ `category` پیش‌فرض `"OTHER"` | متوسط |
| laravel-rust-multipay، saleor-iran-payments | هیچ‌کدام از شش فیلد | ضعیف (دومی هرگز پرداخت live نداشته) |
| متن خطای 1003 در plugin رسمی | از merchant می‌خواهد آدرس، کدپستی و موبایل را بررسی کند | **نشانه‌ی validation** |

**وضعیت: CONFLICT و اثبات‌نشده.** مقدار خالی احتمالاً پذیرفته می‌شود، اما هیچ منبعی یک پرداخت موفق live بدون این داده‌ها نشان نمی‌دهد. توجه (استنباط): در WooCommerce این فیلدها معمولاً پر هستند؛ پس fallback خالیِ plugin ثابت نمی‌کند server آن را قبول می‌کند.

### 2.3 حالت‌های خرابی

| حالت | نشانه | اثر | کشف |
|---|---|---|---|
| create رد می‌شود | HTTP 400، `code: 1003` | مشتری نمی‌تواند با TorobPay بپردازد؛ پولی جابه‌جا نمی‌شود | T1 |
| create قبول، ریسک/اعتبارسنجی بعدی رد می‌کند (مستند نیست) | نرخ بالای `state=FAILED` | افت conversion | پایش نرخ `FAILED` |
| demo یا قرارداد داده‌ی واقعی بخواهد (مستند نیست) | رد go-live | تأخیر | سؤال از پشتیبانی |
| TorobPay بعداً سخت‌گیر شود | 1003 ناگهانی | توقف روش | alert روی 1003 |

### 2.4 تصمیم

| گزینه | مزیت | عیب | Trade-off |
|---|---|---|---|
| **A.** افزودن `customer?` و `category?` به interface، با fallback `""` | مطابق مستند، پایدار، برای provider بعدی هم مفید | تغییر core type و checkout؛ جمع‌آوری PII | هزینه‌ی توسعه در برابر ریسک توقف |
| **B.** ارسال `""` و category ثابت | بدون تغییر | متکی به رفتار مستندنشده | سرعت در برابر پایداری |
| **C.** ارائه‌نکردن تا پاسخ پشتیبانی و T1 | بدون ریسک | تأخیر | — |

**پیشنهاد: A**، همراه feature flag و آزمون T1 پیش از go-live. امروز مثل B کار می‌کند و اگر TorobPay سخت‌گیر شود redesign لازم ندارد. **داده‌ی ساختگی هرگز ارسال نشود.**

### 2.5 پیاده‌سازی

```ts
type TorobCustomer = {
  fullName?: string; address?: string; postalCode?: string; city?: string; province?: string;
  registeredMobile?: string;   // فقط موبایلِ حساب کاربری؛ نه موبایل تماس checkout
  contactMobile?: string;
};
type TorobItem = { id: string; title: string; quantity: number; unitPriceIRR: number; category?: string };

const latinDigits = (s: string) =>
  s.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
   .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

const mobile98 = (m?: string): string => {
  const d = latinDigits(m ?? "").replace(/\D/g, "").replace(/^(0098|98|0)/, "");
  return /^9\d{9}$/.test(d) ? `+98${d}` : "";
};

const text = (v?: string) => v?.trim() ?? "";

function torobCustomerFields(c: TorobCustomer = {}) {
  const contact = mobile98(c.contactMobile);
  return {
    address: text(c.address),
    postalCode: latinDigits(text(c.postalCode)),
    customer_full_name: text(c.fullName),
    city: text(c.city),
    province: text(c.province),
    registration_phone_number: mobile98(c.registeredMobile),
    ...(contact ? { mobile: contact } : {}),
  };
}

function torobCart(cartId: string, amountIRR: number, items: TorobItem[], fallbackCategory: string) {
  return [{
    cartId, totalAmount: amountIRR,
    isShipmentIncluded: true, isTaxIncluded: true, shippingAmount: 0, taxAmount: 0,
    cartItems: items.map((i) => ({
      id: i.id, name: i.title, count: i.quantity, amount: i.unitPriceIRR,
      category: text(i.category) || fallbackCategory,
    })),
  }];
}
```

- خطای 1003 در create: نتیجه `failed` و alert با برچسب «B1 یا `paymentMethodTypeDto`»؛ retry خودکار ندارد.
- `fallbackCategory`، `paymentMethodTypeDto` (`INSTALLMENT`) و base URL در config باشند.
- PII (آدرس، کدپستی، نام، موبایل) در log ثبت نشود.

### 2.6 آزمون (توسط شما؛ روی production)

T1 یک order واقعی `NEW` می‌سازد؛ تا کسی پرداخت نکند پولی جابه‌جا نمی‌شود و خودش منقضی می‌شود.

```bash
BASE=https://cpg.torobpay.com
TOKEN=$(curl -sS -X POST "$BASE/api/online/v1/oauth/token" -u "$TP_CLIENT_ID:$TP_CLIENT_SECRET" \
  --data-urlencode grant_type=password --data-urlencode scope=online-merchant \
  --data-urlencode "username=$TP_USERNAME" --data-urlencode "password=$TP_PASSWORD" | jq -r .access_token)

probe() {  # $1 = transactionId یکتا ، $2 = فیلدهای مشتری (JSON بدون آکولاد، با کامای انتهایی)
  curl -sS -i -X POST "$BASE/api/online/payment/v1/token" \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
    -d "{$2\"amount\":2000000,\"paymentMethodTypeDto\":\"INSTALLMENT\",
         \"returnURL\":\"https://YOUR-SHOP/payment/callback/$1\",\"transactionId\":\"$1\",
         \"cartList\":[{\"cartId\":\"$1\",\"totalAmount\":2000000,
           \"cartItems\":[{\"id\":\"1\",\"name\":\"test\",\"category\":\"general\",\"count\":1,\"amount\":2000000}]}]}"
}

# T1a: خالی
probe b1-empty '"address":"","postalCode":"","customer_full_name":"","city":"","province":"","registration_phone_number":"",'
# T1b: حذف‌شده
probe b1-omitted ''
# T1c: داده‌ی واقعی خودتان (جای‌گذاری کنید)
probe b1-real '"address":"<...>","postalCode":"<...>","customer_full_name":"<...>","city":"<...>","province":"<...>","registration_phone_number":"+989<...>",'
```

| نتیجه | اقدام |
|---|---|
| T1a موفق | مقدار خالی در create پذیرفته است؛ ادامه با T1d |
| T1a خطا، T1b موفق | فیلد خالی را حذف کنید، `""` نفرستید |
| T1a و T1b خطا، T1c موفق | داده‌ی واقعی الزامی است: گزینه‌ی A کامل یا C |
| هر سه 1003 | علت دیگر است: `paymentMethodTypeDto` (آزمون T2 در پیوست C)، فرمت موبایل یا مبلغ |

**T1d (end-to-end):** یک خرید واقعی کوچک، سپس `cancel` در کمتر از 30 دقیقه تا مبلغ از درگاه برگردد. موفقیت create به‌تنهایی پایان پرداخت را ثابت نمی‌کند. کارمزد احتمالی این آزمون مشخص نیست.

**پیام آماده برای پشتیبانی:**
> «در سرویس token، اگر address، postalCode، customer_full_name، city، province، registration_phone_number و category خالی ارسال شوند یا ارسال نشوند، ساخت سفارش، اعتبارسنجی مشتری و قرارداد پذیرندگی بدون مشکل انجام می‌شود؟ سامانه‌ی ما این داده‌ها را هنگام ساخت پرداخت ندارد.»

**معیار بستن B1:** پاسخ مکتوب TorobPay، یا موفقیت T1 و T1d.

---

## 3. تغییرات لازم در consumer

| # | تغییر | دلیل | Provider |
|---|---|---|---|
| 1 | `providerData` قابل نوشتن در create **و** callback (پیش از verify) و تحویل آن به job | بدون `trackingCode` و `type`، پاسخ گم‌شده‌ی verify حل نمی‌شود و ممکن است مشتری وام داشته باشد ولی order پرداخت‌نشده بماند | Digipay (الزامی)؛ SnappPay (`returnOkSeen`، توصیه) |
| 2 | Callback route: `POST` و `GET`؛ urlencoded، multipart و JSON؛ بدون CSRF و session؛ پاسخ 303 | callback cross-site است | همه |
| 3 | lock به‌ازای attempt و update شرطی وضعیت | callback تکراری و همزمانی با job | همه |
| 4 | **guard سطح order:** اگر order با روش دیگری پرداخت یا غیرقابل پرداخت شده، `verify` نزنید | جلوگیری از وام ناخواسته | Digipay، SnappPay، TorobPay |
| 5 | refund ledger (ثبت **پیش** از call) و poller بلندمدت | retry کور می‌تواند refund دوباره بسازد | Digipay، SalamPay |
| 6 | قرارداد refund بر اساس `newTotal`؛ adapter در صورت نیاز delta را حساب کند | تفاوت معنای amount | همه |
| 7 | scheduler جدا برای هر provider (بخش 4) | مهلت‌های متفاوت | همه |
| 8 | surcharge = 0 و تخفیف فقط پس از تأیید provider | قواعد پذیرندگی | همه |
| 9 | روش بدون `mobile` پنهان شود | الزامی است | Digipay، SnappPay |
| 10 | `customer?` و `category?` | B1 | TorobPay (SnappPay: category ثابت) |
| 11 | egress IP ثابت (حداکثر 3) | allow-list | SnappPay |
| 12 | نمایش `title_message` و `description` از eligibility | الزام SnappPay | SnappPay، TorobPay |

**تصمیم عملیاتی باز (SnappPay):** مستند آن پیش از `cancel` و `update` تأیید انسانی می‌خواهد، ولی refund شما background و خودکار است.

| گزینه | مزیت | عیب |
|---|---|---|
| تأیید admin پیش از enqueue | مطابق مستند؛ کنترل سقف نرخ لغو | یک مرحله‌ی دستی |
| کاملاً خودکار | بدون کار دستی | خلاف توصیه؛ عملیات برگشت‌ناپذیر |

**پیشنهاد:** تأیید در لحظه‌ی ثبت درخواست refund توسط admin؛ اجرا خودکار بماند.

---

## 4. طراحی adapter

```ts
type Result = "paid" | "already-verified" | "pending" | "failed" | "cancelled" | "retryable";
type ProviderId = "digipay" | "snapppay" | "torobpay" | "salampay";
type Source = "return-ok" | "return-failed" | "job";
type Item = { id: string; title: string; quantity: number; unitPriceIRR: number; category?: string };
type Customer = {
  mobile?: string; fullName?: string; address?: string; postalCode?: string;
  city?: string; province?: string;
};
type Attempt = {
  attemptId: string; orderId: string; provider: ProviderId;
  amountIRR: number;                        // total فعلی؛ پس از هر refund کم می‌شود
  createdAt: number; recordedPaid: boolean;
  providerData: Record<string, unknown>;    // در create و callback نوشته می‌شود
};

interface PaymentProvider {
  readonly id: ProviderId;
  readonly rules: { surcharge: false; mobileRequired: boolean; asyncRefund: boolean; needsCallbackData: boolean };
  eligibility?(amountIRR: number): Promise<{ show: boolean; title?: string; description?: string }>;
  create(a: Attempt, items: Item[], customer: Customer, callbackUrl: string): Promise<
    { redirectUrl: string; providerData: Record<string, unknown> } | { result: "failed" | "retryable" }>;
  /** فقط اعتبارسنجی ورودی غیرقابل‌اعتماد؛ هرگز نتیجه‌ی مالی نمی‌دهد. */
  readCallback(a: Attempt, method: "GET" | "POST", body: Record<string, string>):
    { source: "return-ok" | "return-failed"; providerData?: Record<string, unknown> } | null;
  confirm(a: Attempt, source: Source, order: { payableAndUnpaid: boolean }): Promise<Result>;
  /** newTotalIRR = 0 یعنی full refund. */
  refundTo(a: Attempt, newTotalIRR: number, remaining: Item[]): Promise<Result>;
  reportDelivery?(a: Attempt, d: { deliveredAt: number; invoiceNumber: string; products: string[] }): Promise<Result>;
}
```

### قواعد مشترک

- `paid` فقط وقتی که پاسخ provider مبلغ را **برابر** اثبات کند؛ مبلغ متفاوت: `retryable` و بررسی دستی.
- callback فقط trigger است؛ `attemptId` از path و identifierها از storage خودتان.
- نتیجه‌ی نامعلوم هرگز `failed` نمی‌شود، مگر منبع نشان دهد پول خودکار برمی‌گردد.
- همه‌ی مبالغ integer و IRR؛ IRT × 10.
- پیش از هر refund وضعیت خوانده شود؛ درخواست با نتیجه‌ی نامعلوم کور تکرار نشود.
- `Authorization`، secretها، tokenها و PII در log ثبت نشوند.

### Job

| Provider و حالت | رفتار |
|---|---|
| Digipay، callback ذخیره‌شده بدون نتیجه | فوراً `verify`؛ هر 1 دقیقه تا 5 دقیقه؛ هر 15 دقیقه تا 24 ساعت؛ سپس دستی |
| Digipay، بدون callback | بدون API call؛ `failed` پس از 60 دقیقه |
| SnappPay، `PENDING` بدون return `OK` | فقط `status`؛ **verify نزنید**؛ `failed` پس از 24 ساعت |
| SnappPay، `VERIFY` | `settle` فوری و تکرار تا `SETTLE` |
| TorobPay، `PENDING` | `verify` (با guard)؛ هر 2 تا 3 دقیقه تا دقیقه‌ی 45؛ سپس کندتر |
| SalamPay، pending | 60 ثانیه، سپس هر 15 دقیقه تا 24 ساعت |

زمان‌بندی‌ها انتخاب مهندسی‌اند مگر مهلت‌های ذکرشده در بخش 1.

**چرا رفتار job در SnappPay و TorobPay فرق دارد:** plugin رسمی TorobPay خودش روی order با وضعیت `PENDING` متد `verify` را صدا می‌زند (`torobpay_process_pending`). برای SnappPay چنین شاهدی نیست؛ فعال‌کردن آن فقط پس از آزمون stage.

---

## 5. core مشترک SnappPay و TorobPay

مسیرهای `/api/online/v1/oauth/token`، `/api/online/offer/v1/eligible` و `/api/online/payment/v1/{token,verify,settle,status,revert,cancel,update}` و envelope `successful`/`response` یکسان‌اند. تفاوت‌ها باید config یا hook باشند:

| موضوع | SnappPay | TorobPay |
|---|---|---|
| خطا | `errorData.errorCode` | `error` یا `errorData` (هر دو را بخوانید) |
| `cartId` و item `id` | integer | string |
| `transactionId` | 5 تا 10 رقم، یا طولانی‌تر با حرف | string یکتا |
| فیلدهای مشتری | `mobile` | B1 |
| `commissionType` | 100 | ارسال نشود |
| Status | `PENDING`، `VERIFY`، `SETTLE`، `CANCEL`، `REVERT` | بدون `CANCEL` |
| Token cache | مستند می‌گوید cache نشود | تا 55 دقیقه |
| Job verify | خیر | بله |
| IP allow-list | دارد | مستند نیست |
| محدودیت partial refund | total کمتر | فقط `ONGOING`؛ نه برای order تخفیف‌دار؛ پنجره‌ی 30 روزه |

---

## 6. ترتیب پیشنهادی

1. تغییرات مشترک consumer (بخش 3).
2. core مشترک + **SnappPay**: استعلام کامل و stage دارد.
3. **TorobPay** روی همان core، پس از T1.
4. **Digipay**: نیازمند تغییرهای 1 و 5.
5. **SalamPay**: پشت flag خاموش تا تأیید.

Trade-off: اگر اولویت تجاری با Digipay است، می‌تواند هم‌زمان با SnappPay پیش برود؛ هزینه‌اش دو شکل متفاوت adapter در یک زمان است.

### Gate هر provider پیش از go-live

| Provider | باید انجام شود |
|---|---|
| همه | قرارداد و credential؛ یک خرید واقعی، یک partial و یک full refund؛ آزمون قطع callback |
| SnappPay | ثبت IP و callback؛ آزمون‌های stage؛ demo review؛ بررسی حداقل فروش ماهانه در قوانین پذیرنده |
| TorobPay | B1؛ تعیین `paymentMethodTypeDto`؛ آزمون refund دوم پس از partial |
| Digipay | ذخیره‌ی callback؛ آزمون verify دوباره و مهلت 3 دقیقه |
| SalamPay | تأیید کتبی وضعیت «پرداخت‌شده» و رفتار refund |

---

## 7. موارد باز اولویت‌دار

| # | مورد | اگر غلط باشد | راه بستن |
|---|---|---|---|
| 1 | TorobPay: B1 | روش کار نمی‌کند | T1 و پشتیبانی |
| 2 | SalamPay: کدام status یعنی paid | کالا بدون پول، یا پول بدون order | پشتیبانی |
| 3 | Digipay: auto-reverse وام و پیش‌پرداخت را کامل آزاد می‌کند؟ | مشتری بدهکار بدون خرید | آزمون و پشتیبانی |
| 4 | SnappPay: مهلت verify و status پیش از آن | فروش از دست می‌رود یا job غلط | stage |
| 5 | تکرار refund / cancel / update در هر چهار | refund دوباره یا گیرکرده | آزمون و پشتیبانی |
| 6 | TorobPay: update یا cancel پس از partial | refund دستی | پشتیبانی |
| 7 | TorobPay و SnappPay: مهلت واقعی settle | نهایی‌شدن یا برگشت ناخواسته | پشتیبانی |
| 8 | مجازبودن تخفیف مخصوص روش | نقض قرارداد | پشتیبانی |
| 9 | محیط تست Digipay، TorobPay، SalamPay | آزمون فقط با پول واقعی | پشتیبانی |

فهرست کامل، safe default، `curl` و سؤال‌های فارسی هر provider در بخش 14 پیوست‌هاست.

---

## 8. اقدامات شما

1. تصمیم B1 (پیشنهاد: گزینه‌ی A).
2. اجرای T1 و ارسال پیام پشتیبانی TorobPay.
3. درخواست مستند رسمی و پاسخ Q1 تا Q3 از SalamPay (پیوست D).
4. تهیه‌ی IP ثابت و دریافت دسترسی stage از SnappPay.
5. دریافت دسترسی test از Digipay.

---

## 9. بازبینی متقاطع و محدودیت‌ها

**اصلاح‌شده در بازبینی**

- TorobPay: یک fact تأییدشده از open items حذف شد.
- TorobPay و Digipay: guard «order پرداخت‌شده یا غیرقابل پرداخت» به job اضافه شد.
- SnappPay: آستانه‌ی «call per order» مبهم بود و صریح شد؛ حداقل فروش ماهانه (100 order و 500 میلیون تومان، SINGLE-SOURCE) اضافه شد.

**محدودیت‌ها**

- هیچ آزمون live انجام نشده؛ آزمون‌های انجام‌شده فقط typecheck کد و syntax دستورها و simulation منطق adapterهاست.
- مستند TorobPay به‌صورت تصویر صفحه خوانده شد؛ کدهای خطای SnappPay از نسخه‌ی قدیمی 1.7 (mirror) است.
- plugin‌های رسمی SnappPay و پنل‌های merchant بررسی نشدند.
- ناشر کد SalamPay اثبات نشده است.
- قیمت‌ها، مهلت‌ها و قواعد پذیرندگی تغییر می‌کنند؛ پیش از go-live دوباره بررسی شوند.

---

## پیوست A: Digipay (مشخصات کامل)

**Scope and reading choices.** Product researched: Digipay UPG (Unified Payment Gateway) for online checkout on the merchant's own site: wallet (`11`), CPG credit (`5`), BNPL (`13`), CREDIT-CARD (`24`). Wallet is included because it uses the same API. In-store and marketplace sales are out. "Settle" is read as "the step that finalises a verified payment"; Digipay documents no separate settle call. The six consumer results are applied to verification as written; for refunds `cancelled` = refund completed, for delivery `paid` = report accepted. Refund and delivery results describe that operation; a failed delivery report never changes a paid payment.

**Legend.** `[S1, CONFIRMED]` = source id (section 15) and status. CONFIRMED = official document plus one agreeing source separate from it: third-party code, or the official plugin (same publisher, separately written running code). SINGLE-SOURCE = one official or provider-published source. UNVERIFIED = only third-party or lead. CONFLICT and NOT DOCUMENTED as named. CONSTRUCTED = example built by the researcher, not copied from a source. No Digipay API was called; all behaviour below comes from documents and code.

---

### 1. Verdict

**READY WITH LIMITS.** Access: **PUBLIC** (docs and official plugin are readable; live use needs a merchant account).

- Buildable now: login, create, redirect, callback, verify, delivery report, full and partial refund, refund inquiry.
- **Required change in the consumer:** there is no purchase-status call, and verify needs `trackingCode` and `type`, which arrive only in the callback. Persist both at callback time and give them to the background job. Without this, a lost verify response cannot be resolved by software.
- Not offered or not documented: eligibility check, amount limits, payment-page lifetime, delivery deadline, test-access procedure.
- A payment-method surcharge conflicts with Digipay's published price rule.

---

### 2. Flow

| # | Step | Who | Deadline |
|---|---|---|---|
| 1 | Get access token (cache it) | server | token lives `expires_in` s (sample 3599) `[S1, SINGLE-SOURCE]` |
| 2 | Create ticket `POST tickets/business?type=11`; store `providerId`, amount, `redirectUrl` | server | none documented |
| 3 | Redirect browser to `redirectUrl` | browser | page lifetime **not documented** `[S1,S2, NOT DOCUMENTED]` |
| 4 | Customer chooses wallet / credit / BNPL and pays on Digipay | customer | not documented |
| 5 | Browser returns to `callbackUrl` (POST on success; possibly empty GET on cancel) | browser | — |
| 6 | Check `providerId` and `amount`; **persist `trackingCode`, `type`**; then verify | server | **3 minutes after successful payment**, else auto-reverse `[S1,S3, CONFIRMED]` |
| 7 | Verify `POST purchases/verify?type=<callback type>`; record `paid` only if response amount matches | server | same 3 minutes |
| 8 | Delivery report `POST purchases/deliver?type=` (types 5 and 13 only), after goods are delivered | server | **not documented** `[S1, NOT DOCUMENTED]` |
| 9 | Refund, if needed: `POST refunds?type=`, then poll `GET refunds/{id}?type=` until status ≠ 2 | server | refund window and time-to-final **not documented** |

There is no eligibility step, no purchase inquiry, no settle step and no cancel call.

---

### 3. Environments and credentials

| Environment | Base URL | Status |
|---|---|---|
| Production | `https://api.mydigipay.com/digipay/api` | `[S1,S2,S3, CONFIRMED]` |
| Test (UAT) | `https://uat.mydigipay.info/digipay/api` | `[S2, SINGLE-SOURCE]` (official plugin code; also S4, S11, S12). The current docs list only production. |

- Allow outbound traffic to `api.mydigipay.com` and call it by host name, not IP (a CDN is used) `[S1, SINGLE-SOURCE]`.
- Test access procedure: **NOT DOCUMENTED**. Digipay's integration article tells sellers to test only with the method Digipay defines for them `[S8, SINGLE-SOURCE]`. The plugin hard-codes `liveApi = true`, so it never uses the test host `[S2]`.

| Credential | Format | Secret | Used in |
|---|---|---|---|
| `username` | string, format not documented | treat as secret | login body |
| `password` | string | yes | login body |
| `client_id` | string | treat as secret | `Authorization: Basic base64(client_id:client_secret)` |
| `client_secret` | string | yes | same header |

Status of the four credentials and how to get them (merchant panel or support): `[S1,S2,S6, CONFIRMED]`.

**Published test values:** none. The docs show only placeholders (`sampleUsername`).

**Merchant setup**
1. Register at `https://merchant.mydigipay.com/` (sign-up link on the docs page; the link was not opened) and complete the store registration and contract `[S1,S6]`.
2. Obtain the four credentials `[S1, S6]`.
3. Server IP, domain, callback URL registration, Referer check, Iran-only access: **NOT DOCUMENTED** (looked in S1, S2, S6, S8). Ask support before launch (section 14).

---

### 4. Operations

Common headers for every JSON call:

```
Authorization: Bearer <access_token>
Content-Type: application/json; charset=UTF-8
Agent: WEB
Digipay-Version: 2022-02-02
```

`Agent: WEB` and `Digipay-Version` (format `yyyy-MM-dd`; the docs say it is the implementation date, not one fixed value; the plugin sends `2022-02-02`) `[S1,S2,S3, CONFIRMED]`. The docs require the full header set for create, and at least `Authorization` and `Content-Type` for verify, deliver and refund `[S1]`.

#### 4.1 Login

`POST {base}/oauth/token` · `[S1,S2,S3, CONFIRMED]`
Headers: `Authorization: Basic base64(client_id:client_secret)`.
Body encoding: **CONFLICT** — docs say `form-data` (multipart) `[S1]`; the official plugin sends `application/x-www-form-urlencoded` `[S2]`. Use multipart (documented). With `fetch`, pass a `FormData` body and do not set `Content-Type` yourself. A wrong choice fails visibly at login and moves no money.

| Request field | Type | Required | Value |
|---|---|---|---|
| `username` | string | yes | |
| `password` | string | yes | |
| `grant_type` | string | yes | `password` |

| Response field | Type | Note |
|---|---|---|
| `access_token` | string | |
| `refresh_token` | string | |
| `token_type` | string | `bearer` |
| `expires_in` | int, seconds | sample 3599; docs state access-token TTL 3600 s |
| `scope`, `jti` | string | present in the sample |

Success (copied from S1):

```
POST /digipay/api/oauth/token
Authorization: Basic aXV5cml3eTg4OmpoczY1ZGZn
(form) username=sampleUsername&password=samplePassword&grant_type=password

200
{"access_token":"eyJhbGciOiJSUzI1NiIsInR5cCI6Ikxxx","token_type":"bearer",
 "refresh_token":"eyJhbGciOiJSUzI1NiIsInR5cCI6xxxx","expires_in":3599,
 "scope":"USER WALLET_BUSINESS_INTEGRATION BUSINESS_API test Permission_Test",
 "jti":"RkuR_-p7mSP4VJzYrxZpRvGI5ww"}
```

Error — CONSTRUCTED. HTTP 401 for bad credentials is documented; the body is not. The plugin reads either `result.message` or `error` `[S2]`. Assumed field: `error` and its value.

```
401
{"error":"invalid_grant"}
```

Repeat behaviour: tokens may be reused until expiry `[S1]`. Whether a new login invalidates older tokens is not documented. Use single-flight login.
Deadline: none documented.

#### 4.2 Refresh token

`POST {base}/oauth/token` · header and body encoding as 4.1 `[S1,S2, CONFIRMED]`.

| Request field | Type | Required | Value |
|---|---|---|---|
| `grant_type` | string | yes | `refresh_token` |
| `refresh_token` | string | yes | from login |

| Response field | Type | Note |
|---|---|---|
| `access_token` | string | replace the old one |
| `refresh_token` | string | replace if returned |
| `token_type`, `expires_in` | string, int | as 4.1 |

Request (copied from S1):

```
POST /digipay/api/oauth/token
Authorization: Basic aXV5cml3eTg4OmpoczY1ZGZn
(form) grant_type=refresh_token&refresh_token=YtMDc4ZC00MDQ0LTgxNmQtNzQ3NTYwOTU0Y2M3IiwiYX
```

Success — CONSTRUCTED from the docs' statement that the fields match login.

```
200
{"access_token":"eyJ-new","token_type":"bearer","refresh_token":"eyJ-new","expires_in":3599}
```

Error — CONSTRUCTED. HTTP 401 is documented; the body and the field `error` are assumed.

```
401
{"error":"invalid_grant"}
```

Repeat behaviour: whether a refresh token is single-use is not documented. Deadline: refresh-token lifetime not documented. On 401, log in again `[S1]`.

**Expired or invalid access token:** HTTP 401 `[S1,S2, CONFIRMED]`. Get a new token (refresh, or log in again) and repeat the failed call once. The official plugin logs in again and repeats once for every JSON call, refunds included `[S2, SINGLE-SOURCE]`.

#### 4.3 Create ticket

`POST {base}/tickets/business?type=11` — `11` for every UPG product `[S1,S2,S3, CONFIRMED]`.

| Field | Type | Required | Rule | Status |
|---|---|---|---|---|
| `amount` | Long | yes | rials | `[S1,S2,S3, CONFIRMED]` |
| `cellNumber` | String | yes | `09xxxxxxxxx` | `[S1,S2, CONFIRMED]` |
| `providerId` | String | yes | unique per purchase, ≤ 100 chars | name `[S1,S2,S3, CONFIRMED]`; length `[S1, SINGLE-SOURCE]` |
| `callbackUrl` | String | yes | plugin adds a query string, so query strings work `[S2]` | `[S1,S2, CONFIRMED]` |
| `basketDetailsDto` | Object | depends on product (Credit, BNPL) | | `[S1, SINGLE-SOURCE]` |
| `basketDetailsDto.basketId` | String | | **≤ 30 chars** | `[S1, SINGLE-SOURCE]` |
| `basketDetailsDto.items[].productCode` | String | | | `[S1,S2, CONFIRMED]` |
| `…items[].brand` | String | | | `[S1,S2, CONFIRMED]` |
| `…items[].productType` | Number (integer) | | 1 durable, 2 consumable, 3 service, 4 consumable-durable | `[S1,S2, CONFIRMED]` |
| `…items[].count` | Integer | | | `[S1,S2, CONFIRMED]` |
| `…items[].sellerId`, `supplierId`, `categoryId` | | not in docs | plugin sends `1`, `1`, first category or `"0"` | `[S2, SINGLE-SOURCE]` |

| Response field | Type |
|---|---|
| `redirectUrl` | String |
| `ticket` | String |
| `result.status` | Integer (`0` = success) |
| `result.title`, `result.message`, `result.level` | String |

`redirectUrl` + `result.status == 0` `[S1,S2, CONFIRMED]`.

Success (copied from S1):

```
POST /digipay/api/tickets/business?type=11
{"cellNumber":"09190070450","amount":100000000,"providerId":"order-1106111147",
 "callbackUrl":"https://www.example.com/callback",
 "basketDetailsDto":{"basketId":"basket-1106111147",
   "items":[{"productCode":"SKU-1001","brand":"SampleBrand","productType":1,"count":1}]}}

200
{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},
 "ticket":"v2:ab17ec383d654be3b009f9fc45202f80",
 "redirectUrl":"https://www.mydigipay.com/web-pay/tgs/v2:ab17ec383d654be3b009f9fc45202f80"}
```

Error — CONSTRUCTED from the documented code table. Assumed: HTTP 422, `level`, absence of other fields.

```
422
{"result":{"status":9031,"message":"اعطای تیکت برای کاربر مورد نظر امکان‌پذیر نمی‌باشد","level":"ERROR"}}
```

Repeat behaviour: reusing a `providerId` with different data may give `9008` / `6024` `[S1]`. Behaviour for identical data is not documented. Use a new `providerId` for every attempt.
Deadline: none documented.

#### 4.4 Redirect

Send the browser to `redirectUrl` with a plain GET (302 or link) `[S1,S2]`. No form post is needed.

#### 4.5 Verify

`POST {base}/purchases/verify?type={callback type}` with a JSON body `[S1,S2,S3, CONFIRMED]`.
Older integrations call `purchases/verify/{trackingCode}` (S11; S3 before 2026-12-18). Do not copy that form.

| Request field | Type | Required |
|---|---|---|
| `trackingCode` | String | yes (from callback) |
| `providerId` | String | yes (**the stored one**, never the callback's) |

| Response field | Type | Required |
|---|---|---|
| `trackingCode` | String | yes |
| `providerId` | String | yes |
| `amount` | Long, rials | yes `[S1,S3, CONFIRMED]` |
| `paymentGateway` | Integer: 3 wallet, 4 CPG, 10 BPG | yes `[S1, SINGLE-SOURCE]` |
| `result.status`, `result.message`, `result.level` | | yes |
| `result.title`, `fpCode`, `fpName`, `terminalId`, `rrn`, `maskedPan`, `pspCode`, `pspName`, `bankAccount`, `hashedPan` | String | no |
| `additionalInfo.{prepaymentAmount,cashAmount,creditAmount}` | Long | no (`prepaymentAmount` = prepayment + fee) |
| `additionalInfo.{instantFinalization,generateInvoice}` | Boolean | no (`instantFinalization`: whether the customer's contract is finalised) |
| `finalizeDate` | Long, epoch ms | no |
| `creditProviderInfo.{creditAmount,cashAmount}` | Long, nullable | no |

Request (copied from S1):

```
POST /digipay/api/purchases/verify?type=5
{"trackingCode":"10357963991735727353649","providerId":"order-1106111147"}
```

Success (S1 BNPL sample; the docs say it is a different transaction from the request above; nulls omitted):

```
200
{"result":{"status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},
 "trackingCode":"15536625891786271915844","providerId":"17207",
 "rrn":"6577996331786271957790","amount":42207000,"paymentGateway":10,
 "fpCode":"7","fpName":"DIGIPAY",
 "additionalInfo":{"prepaymentAmount":0,"cashAmount":10551750,"creditAmount":31655250,
                   "instantFinalization":false,"generateInvoice":false},
 "finalizeDate":1786271957814}
```

Error — CONSTRUCTED. Assumed: HTTP 422, `level`.

```
422
{"result":{"status":9009,"message":"محدوده زمانی تایید تراکنش گذشته است","level":"ERROR"}}
```

Success test: HTTP 200 **and** `result.status == 0` `[S1,S2,S3, CONFIRMED]`.
Repeat behaviour: verifying an already verified purchase returns HTTP 200 with the earlier success data `[S1, SINGLE-SOURCE]`. How long this holds is not documented.
Deadline: 3 minutes from successful payment; afterwards the transaction is auto-reversed, money returns to the customer, and verify errors `[S1,S3, CONFIRMED]`.

#### 4.6 Delivery report

`POST {base}/purchases/deliver?type={callback type}` `[S1,S2,S3, CONFIRMED]`. Mandatory for CREDIT (5) and BNPL (13) only `[S1,S2,S3, CONFIRMED]`. Send after the goods or service are delivered `[S1]`.

| Field | Type | Required | Status |
|---|---|---|---|
| `deliveryDate` | Long, **epoch milliseconds** | yes | `[S1,S2, CONFIRMED]` (S11 sends `YYYY-MM-DD`; do not copy) |
| `invoiceNumber` | String | yes | `[S1,S2, CONFIRMED]` |
| `trackingCode` | String | yes | `[S1,S2, CONFIRMED]` |
| `products` | String[] (Persian product name and model) | yes | `[S1,S2, CONFIRMED]` |

Response: `result.status`, `result.message`, `result.level`.

Success (copied from S1):

```
POST /digipay/api/purchases/deliver?type=5
{"deliveryDate":1592502763000,"invoiceNumber":"7471288365484",
 "trackingCode":"5239470511667728782510",
 "products":["گوشی موبایل مدل Galaxy A54","کاور سیلیکونی مدل SoftCase"]}

200
{"result":{"status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"}}
```

Error — CONSTRUCTED. Assumed: HTTP 422, `level`.

```
422
{"result":{"status":9012,"message":"وضعیت خرید برای این درخواست صحیح نمی‌باشد","level":"ERROR"}}
```

Repeat: HTTP 200, the new body is **not** applied; a report cannot be corrected `[S1, SINGLE-SOURCE]`.
Deadline: **NOT DOCUMENTED** (S1, S2, S6, S7, S8, S9, S10).

#### 4.7 Refund

`POST {base}/refunds?type={refund type}` `[S1,S2,S3, CONFIRMED]`.

| Refund type | Use for purchase type |
|---|---|
| 0 | Debit (automatic return) |
| 11 | Wallet |
| 5 | Credit |
| 13 | BNPL |
| other (24) | agree with Digipay support first `[S1, SINGLE-SOURCE]` |

The numbers equal the callback types `[S1,S2, CONFIRMED]`. Do not use the ticket type or `paymentGateway`.

| Field | Type | Required | Note |
|---|---|---|---|
| `providerId` | String | yes | unique id of **this refund request** |
| `amount` | Long, rials | yes | the amount to return now (not the new total) |
| `saleTrackingCode` | String | yes | purchase `trackingCode` |
| `customerName` | String | no | |
| `description` | String | no | |
| `additionalInfo` | Object | depends on type | `additionalInfo.saleOrderId` for Debit |

Response: `trackingCode` (refund), `result.{title,status,message,level}`.

Success (copied from S1):

```
POST /digipay/api/refunds?type=5
{"providerId":"refund-1592502763000","amount":50000,"saleTrackingCode":"5239470511667728782510"}

200
{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},
 "trackingCode":"571000000098"}
```

Error — CONSTRUCTED. Assumed: HTTP 422, `level`.

```
422
{"result":{"status":9022,"message":"مجموع مبلغ Refund از مبلغ خرید بیشتر است","level":"ERROR"}}
```

- HTTP 200 means **registered**, not refunded `[S1, SINGLE-SOURCE]`.
- Partial refunds: several allowed; their sum must not exceed the purchase `[S1,S3, CONFIRMED]`.
- Repeat: same `providerId` **and same fields** returns the same refund `trackingCode`, whatever its state. Same `providerId` with different data → `6024`, nothing new is created `[S1, SINGLE-SOURCE]`. A new attempt after a final failure needs a new `providerId`.
- While a refund is Pending, send no new refund request for it `[S1]`.
- Deadline (refund window): **NOT DOCUMENTED**.

#### 4.8 Refund inquiry

`GET {base}/refunds/{inquiryId}?type={same type as the request}` `[S1, CONFLICT]`.
`inquiryId` = refund `trackingCode` **or** refund `providerId`; never `saleTrackingCode` `[S1]`.
CONFLICT: S4, S5, S11, S12 use `POST`. The current official page (`GET`) is newer than S5's reading of 2026-10-03. Use `GET`; the call is read-only, so a wrong method only errors.

| Response field | Type |
|---|---|
| `providerId`, `trackingCode` | String |
| `status` | 0 success, 1 failed, 2 pending `[S1,S11, CONFIRMED]` |
| `resultCode` | Integer, failure cause |
| `transferDate` | Long, epoch ms |
| `destinationType` | 0 masked PAN, 1 IBAN, 2 wallet, 3 credit |
| `destination` | String (PAN/IBAN) |
| `bankRefNumbers` | String[], may be empty/null |
| `additionalInfo` | `prepaymentAmount`, `cashAmount`, `creditAmount`, `creditCashAmount` (Long), `needProviderSettlement` (Boolean) |
| `result.{title,status,message,level}` | `result.status` is the outcome of the inquiry call, not of the refund |

Success (copied from S1):

```
GET /digipay/api/refunds/571000000098?type=5

200
{"result":{"title":"SUCCESS","status":0,"message":"عملیات با موفقیت انجام شد","level":"INFO"},
 "providerId":"refund-1592502763000","trackingCode":"571000000098",
 "status":0,"resultCode":0,"transferDate":1592502763000,"destinationType":3}
```

Error — CONSTRUCTED. Assumed: HTTP 422, `level`.

```
422
{"result":{"status":1121,"message":"تراکنش یافت نشد","level":"ERROR"}}
```

Repeat: read-only. Deadline / time to final: **NOT DOCUMENTED**.

#### 4.9 Operations that do not exist, or must not be used

| Operation | State |
|---|---|
| Eligibility | **NOT DOCUMENTED** (S1, S2, searches) |
| Purchase status / inquiry | **NOT DOCUMENTED** (S1, S2; S11 states there is none) |
| Settle / capture | **NOT DOCUMENTED**; verify is the last step before delivery |
| Cancel an unverified payment | none; do not verify and it auto-reverses `[S1]` |
| `POST /reverse` (manual reversal) | **CONFLICT**. Absent from the current docs. Implemented by S3, S4, S11, S12 and described by S5 (window 25 minutes, IPG/DPG only per S5, S12). Body field name also differs (`trackingCode` in S3/S11, `purchaseTrackingCode` in S4/S12). **Do not use it.** Use refund. |

---

### 5. Callback

Route must accept **both** cross-site `POST` and `GET`, be exempt from CSRF checks, and answer on the exact URL registered (a 301/302 turns a POST into an empty GET).

- Success: `POST` with data `[S1,S2, CONFIRMED]`. The plugin reads PHP `$_POST`, so the body is form-encoded `[S2, SINGLE-SOURCE]`. The docs show JSON-like representations and tell merchants to check the real format; accept urlencoded, multipart and JSON.
- Cancel: may be a `GET` with no body `[S1, SINGLE-SOURCE]`.
- Failure (credit/BNPL): `result=FAILURE` with fields `[S1, SINGLE-SOURCE]`.

| Field | Type | Success | Failure | Cancel | Note |
|---|---|---|---|---|---|
| `result` | `SUCCESS` / `FAILURE` | yes (may be absent for wallet, see below) | `FAILURE` | may be absent | |
| `trackingCode` | String (23 digits in samples; keep as string) | yes | yes | may be absent | needed for verify |
| `providerId` | String | yes | yes | may be absent | identifies the payment |
| `amount` | Long, rials | yes | yes | may be absent | |
| `type` | Integer 11/5/13/24 | yes | yes | may be absent | needed for verify, deliver, refund |
| `isCredit` | Boolean | credit/BNPL | true | | |
| `creditProvider` | e.g. `DIGIPAY`, `PARSIAN_BANK` | credit/BNPL | | | |
| `repaymentOption` | 0 single, 1 multi | may be absent | | | |
| `rrn` | String, nullable | some methods | | | |
| `psp` | Integer, nullable | some methods | | | |

Field names `trackingCode`, `providerId`, `amount`, `result`, `type`: `[S1,S2, CONFIRMED]`. Type codes 11/5/13/24: `[S1,S2, CONFIRMED]`. The plugin also knows `0` (IPG) and falls back to `0` when `type` is missing `[S2, SINGLE-SOURCE]`.

The wallet data sample has neither `result` nor `type`, although the docs say that sample is not a complete HTTP body `[S1]`.

**Rules**
- `trackingCode` present and `result` not `FAILURE`: validate and verify; verify is the authority.
- `type` missing: verify with `type=0`, as the official plugin does `[S2, SINGLE-SOURCE]`; on any error keep the attempt `retryable` and alert. Test one wallet payment before launch.
- `result=FAILURE` sets `failed` only if no verify has been sent for this attempt; after that, ignore it.
- Never overwrite a stored `trackingCode` with a different one. Keep each and verify each: a forged POST to the attempt URL can carry a false code.

**Signature:** none documented `[S1,S2, NOT DOCUMENTED]`. **Nothing in the callback is trustworthy before verify.** Identify the payment by the URL path (`<attemptId>`), then require `providerId` to equal the stored one.

Samples (copied from S1):

```
BNPL success:
{"result":"SUCCESS","creditProvider":"DIGIPAY","isCredit":true,"repaymentOption":0,
 "amount":8383200,"providerId":"27c10aca-f672-4d06-9222-8e3f87308d9c",
 "trackingCode":"14212206401785573880949","type":13}

Credit failure:
{"amount":233000000,"providerId":"6a774a16d086c3db89c4e5c8",
 "trackingCode":"10663656201786202661350","type":5,"isCredit":true,"result":"FAILURE"}
```

---

### 6. Code map

#### 6.1 Body codes (`result.status`, normally with HTTP 422)

Messages and meanings are from S1. The result columns are this report's adapter policy.
`failed*` = use `failed` only if no earlier verify for this attempt ended with an unknown outcome (timeout, HTTP 5xx, unreadable body, `9011` or another non-final code); otherwise `retryable` and flag for manual check.

| Code | Original message | Meaning | Create | Verify | Deliver | Refund POST | Refund inquiry |
|---|---|---|---|---|---|---|---|
| 0 | عملیات با موفقیت انجام شد | success | pending | paid / already-verified | paid | pending | read `status` |
| 1054 | اطلاعات ورودی اشتباه می‌باشد | bad input | failed | retryable | failed | failed | retryable |
| 1103 | فیچر یافت نشد | feature not found (FAQ: store disabled `[S6]`) | failed | retryable | retryable | retryable | retryable |
| 1121 | تراکنش یافت نشد | not found (refund: sale; inquiry: refund) | retryable | retryable | retryable | failed | retryable; safe to POST again with the same `providerId` |
| 6024 | تراکنش تکراری است | duplicate id, different data | failed | retryable | retryable | retryable + manual check (note below) | retryable |
| 6312 | عودت برای این نوع درخواست غیرفعال است | refund disabled for this type | retryable | retryable | retryable | failed | retryable |
| 6313 | عودت شکست خورده و تلاش خودکار مجدد ممکن نیست | refund failed; check cause, then new request | retryable | retryable | retryable | failed | retryable |
| 9000 | اطلاعات خرید یافت نشد | purchase data not found | retryable | retryable | retryable | retryable | retryable |
| 9001 | توکن پرداخت معتبر نمی‌باشد | invalid payment token | retryable | retryable | retryable | retryable | retryable |
| 9003 | خرید مورد نظر منقضی شده است | purchase expired | failed | failed* | retryable | retryable | retryable |
| 9004 | خرید مورد نظر در حال انجام است | in progress | retryable | pending | retryable | retryable | retryable |
| 9005 | خرید قابل پرداخت نمی‌باشد | not payable | failed | failed* | retryable | retryable | retryable |
| 9006 | خطا در برقراری ارتباط با درگاه پرداخت | gateway communication error | retryable | retryable | retryable | retryable | retryable |
| 9007 | خرید با موفقیت انجام نشده است | purchase did not succeed | retryable | failed* | retryable | retryable | retryable |
| 9008 | این خرید با داده‌های متفاوتی قبلاً ثبت شده است | registered earlier with other data | failed | retryable | retryable | retryable | retryable |
| 9009 | محدوده زمانی تایید تراکنش گذشته است | verify window passed | retryable | failed* | retryable | retryable | retryable |
| 9010 | تایید خرید ناموفق بود | verify failed | retryable | failed* | retryable | retryable | retryable |
| 9011 | نتیجه تایید خرید نامشخص است | verify outcome unknown `[S1,S2, CONFIRMED]` | retryable | **retryable** | retryable | retryable | retryable |
| 9012 | وضعیت خرید برای این درخواست صحیح نمی‌باشد | wrong state for this request | retryable | retryable | retryable | retryable | retryable |
| 9022 | مجموع مبلغ Refund از مبلغ خرید بیشتر است | refunds exceed purchase | retryable | retryable | retryable | failed | retryable |
| 9030 | ورود شماره همراه برای کاربران ثبت‌نام‌شده الزامی است | mobile required | failed | retryable | retryable | retryable | retryable |
| 9031 | اعطای تیکت برای کاربر مورد نظر امکان‌پذیر نمی‌باشد | no ticket for this user | failed | retryable | retryable | retryable | retryable |
| 9035 | Refund برای این خرید مجاز نیست (refund table: عملیات مجاز نیست) | refund/operation not allowed, e.g. other merchant | retryable | retryable | retryable | failed | retryable |
| 9036 | کاربر مقصد توسط پذیرنده احراز نشده است | destination user not verified | retryable | retryable | retryable | failed | retryable |
| 10205 | مبلغ خارج از محدوده مجاز این نوع عودت است | amount outside refund-type limits | retryable | retryable | retryable | failed | retryable |
| any other | — | unknown | retryable | retryable | retryable | retryable (then inquire) | retryable |

Refund POST `6024`: an earlier request already holds this `providerId` with other data `[S1]`. Inquiry shows that older request and returns no total `amount` field, so never report the new request as refunded from it.

#### 6.2 Transport and HTTP

| Condition | Login | Create | Verify | Deliver | Refund POST | Inquiry |
|---|---|---|---|---|---|---|
| 200, status 0 | ok | pending | paid after amount check | paid | pending | read `status` |
| 200, status ≠ 0 or missing | retryable | by table | by table | by table | by table | by table |
| 400 (malformed) | create → failed; other ops → retryable + alert | failed | retryable + alert | failed | retryable + alert | retryable |
| 401 | credentials wrong: create → failed; other ops → retryable | relogin, repeat once | relogin, repeat once | relogin, repeat once | relogin, repeat once | relogin, repeat once |
| 403 | retryable + alert | failed | retryable + alert | retryable | retryable | retryable |
| 404 | retryable | retryable | retryable | retryable | retryable | retryable |
| 422 without readable code | retryable | failed | retryable | retryable | retryable | retryable |
| 500 / 502 / 503 / 504 | retryable | retryable | retryable | retryable | retryable → inquire | retryable |
| Timeout / network error | retryable | retryable (new `providerId` next time) | **retryable** | retryable | retryable → inquire | retryable |
| Unreadable body | retryable | retryable | retryable | retryable | retryable → inquire | retryable |

HTTP meanings 200/400/401/403/404/422/500 are documented `[S1, SINGLE-SOURCE]`.

#### 6.3 Refund inquiry `status` (only when `result.status == 0`)

| `status` | Meaning | Result |
|---|---|---|
| 0 | refunded | cancelled |
| 1 | failed; check `resultCode`. Documented cause: fix, then new `providerId`. Undocumented cause: ask support first | failed |
| 2 | not final; only inquire again | pending |
| other | — | retryable |

---

### 7. Money

| Operation | Field | Unit |
|---|---|---|
| Create | `amount` | IRR `[S1,S2,S3, CONFIRMED]` |
| Callback | `amount` | IRR |
| Verify response | `amount`, `additionalInfo.*Amount` | IRR |
| Refund | `amount` | IRR |
| Refund inquiry | `additionalInfo.*Amount` | IRR |

- IRT input: multiply by 10 before sending (the plugin does the same `[S2]`). Send integers.
- **Minimum / maximum transaction amounts: NOT DOCUMENTED** (S1, S2, S6, searches). Digipay's marketing pages quote per-user credit ceilings only, not API limits `[S14]`. Code `10205` shows that some refund types have amount limits, values unpublished `[S1]`. The plugin hides its "4 instalments" badge below 50,000 IRR; that is a display rule, not an API minimum `[S2]`.
- **Proof of paid amount:** verify returns HTTP 200, `result.status == 0`, `providerId` equal to the stored one, and `amount` exactly equal to the stored IRR amount `[S1,S3, CONFIRMED]`. Compare `amount`, not `cashAmount` or `creditAmount`.

---

### 8. Scenarios

| # | Scenario | What Digipay does | Adapter action → result |
|---|---|---|---|
| 1 | Success, callback, verify ok | POST with `SUCCESS`, `trackingCode`, `type`; verify 200/0 | check `providerId`, `amount` → persist → verify → compare → **paid**; queue delivery for type 5/13 |
| 2 | Customer cancels / credit refused | `FAILURE` POST, or empty GET `[S1]`. Which one for a refusal is not documented | never verify. `FAILURE` → **failed**. Empty GET → **pending**; the job fails it later |
| 3 | Paid, callback never arrives | Auto-reverse after 3 min `[S1,S3, CONFIRMED]`; no way to look it up | job: **pending**, then **failed** after the give-up time (section 11). Safe because money returns |
| 4 | Verify times out after Digipay processed it | Repeat verify returns the earlier success `[S1, SINGLE-SOURCE]` | retry verify in the same request; else **retryable**; job re-verifies with the persisted data. **Never failed** on a later error; flag for manual check |
| 5 | Callback twice / concurrent verifies | second verify → 200 success; overlapping calls not documented | lock per attempt. Record already paid → **already-verified** without calling. `9004`/`9011` → pending/retryable |
| 6 | Forged callback / another payment's identifiers | mismatched pair: answer not documented | path `attemptId` + `providerId` check; verify with stored `providerId`; check response `providerId` and `amount`. Anything else → **retryable**/pending, never paid. A forged `FAILURE` is honoured only before any verify was sent (section 5); then it only loses a sale, because the unverified real payment auto-reverses |
| 7 | Different or missing amount | — | callback amount differs: do not verify, do not persist the code → **pending** (auto-reverses). Amount absent: verify and check the response. **Verify succeeded with another amount:** money is captured → **retryable**, alert, refund manually |
| 8 | Verify ok, "settle" fails | no settle call exists | payment is **paid**. A failed delivery report is retried; it does not change the payment |
| 9 | Job asks while customer is still on the page | nothing to ask | no API call → **pending** |
| 10 | Job asks after the deadline | verify after window errors (`9009` expected) | no persisted callback → **failed**. Persisted, verify never sent → verify; a `failed*` code → **failed**, timeout/5xx/unreadable → **retryable**. Persisted with an earlier unknown outcome → verify; only status 0 is decisive, else **retryable** + manual |
| 11 | Token expires between calls | HTTP 401 | refresh or log in, repeat once. Verify and delivery are idempotent; refunds keep the same `providerId` |
| 12 | Surcharge / discount; items do not add up | cart has no price fields, so nothing is checked | send final `amount`. But a price difference breaks Digipay's rule (section 9) |
| 13 | Full cancel: before verify / after verify / after delivery | no cancel call | before: do not verify → auto-reverse. After verify: full refund (**acceptance before delivery is not documented**). After delivery: full refund |
| 14 | Partial, second partial, then full | several refunds allowed `[S1,S3, CONFIRMED]` | three requests, three `providerId`s, amounts = differences; the last = remaining total. Start the next only after the previous is final |
| 15 | Refund times out and runs again | same id + same fields → same refund `[S1, SINGLE-SOURCE]` | inquire by `providerId` first. `1121` → POST the identical stored request |
| 16 | Refund still pending after 15 min | status 2; duration unknown | keep **pending**; keep inquiring on a longer schedule; never a new `providerId`; never report as refunded |
| 17 | Delivery report missing / late / twice | consequence and deadline not documented; twice → 200, no change `[S1]` | retry until accepted; alert after 24 h. Send correct data the first time |

---

### 9. Credit and cart

**Eligibility:** no call exists `[NOT DOCUMENTED]`. Do not block method listing on a remote check. Judging the customer happens on Digipay's page. Show the method when the order has a mobile number and the currency converts to IRR; add your own min/max only if your contract states them.

**What the customer must be shown:** nothing documented. The plugin optionally shows a 4-instalment badge on product pages `[S2]`.

**Customer data:** `cellNumber` only, `09xxxxxxxxx`. National code is not sent. What happens if the payer's Digipay account uses another number is not documented. The documented errors about the mobile or the user are `9030` and `9031`.

**Instalment plans:** BNPL offers one-payment (end of period) and four-payment models `[S1]`; marketing also mentions other counts `[S14]`. The customer chooses on Digipay's page. No request field selects a plan `[NOT DOCUMENTED]`. The callback may return `repaymentOption` 0/1 `[S1, SINGLE-SOURCE]`.

**Cart rules**
- Documented item fields: `productCode`, `brand`, `productType`, `count`. **No unit price, title, discount, shipping or tax.** No arithmetic ties items to `amount`, and no rounding rule exists.
- Whether the cart is required depends on the product and service terms `[S1, SINGLE-SOURCE]`. Send it always, as the plugin does.
- Fields the consumer lacks, with the official plugin's neutral values `[S2, SINGLE-SOURCE]`: `brand: ""`, `productType: 1`, plus `sellerId: 1`, `supplierId: 1`, `categoryId: "0"`. Make `productType` a shop-level setting so services are not declared durable goods.
- `productCode` = item id. `count` = quantity (integer).
- `basketId` ≤ 30: a UUID is 36 (32 without dashes). Use the id if it fits, else the first 30 characters of its base64url SHA-256.

**Surcharge / discount:** Digipay's legal article requires equal price, shipping and after-sales terms for cash and credit sales `[S7, SINGLE-SOURCE]`; its wording: «در فروش نقدی و اعتباری باید یکسان باشد». A 5 % instalment surcharge breaks this. Configure **0 %** for Digipay, or get written permission.

#### Worked example — CONSTRUCTED

Assumed: the three undocumented item fields are accepted; ids and mobile are invented. `basketId` is derived from `providerId` by the rule above.

| Item | Qty | Unit price (IRR) | Line |
|---|---|---|---|
| 101 | 2 | 1,000,000 | 2,000,000 |
| 202 | 1 | 500,000 | 500,000 |
| Items total | | | 2,500,000 |
| Surcharge 5 % | | | 125,000 |
| **Amount** | | | **2,625,000** |

```
POST /digipay/api/tickets/business?type=11
{"amount":2625000,"cellNumber":"09120000000",
 "providerId":"7f9c2a4e-1b3d-4c55-9a10-2f6b8d0e4a11",
 "callbackUrl":"https://merchant.example/payment/callback/7f9c2a4e-1b3d-4c55-9a10-2f6b8d0e4a11",
 "basketDetailsDto":{"basketId":"bkxkrZERjTsvVohLNImoY1AVH0ACtL","items":[
  {"productCode":"101","brand":"","productType":1,"count":2,"sellerId":1,"supplierId":1,"categoryId":"0"},
  {"productCode":"202","brand":"","productType":1,"count":1,"sellerId":1,"supplierId":1,"categoryId":"0"}]}}
```

Verify must return `amount: 2625000`. Returning one unit of item 101 gives a new total of 1,575,000, so refund **1,050,000**. A later full cancel refunds **1,575,000**. Sum: 2,625,000. With the compliant 0 % surcharge the figures are 2,500,000, then 1,000,000 and 1,500,000.

---

### 10. After payment

| Action | Allowed state | Deadline | Identifier | Safe to repeat | Effect on instalments |
|---|---|---|---|---|---|
| Settle | no such call | — | — | — | — |
| Leave unverified (cancel) | before verify | auto after 3 min | — | yes | money returns to customer `[S1]` |
| Delivery report | verified, goods delivered; type 5/13 | not documented | `trackingCode` | yes, no change `[S1, SINGLE-SOURCE]` | not documented |
| Full refund | verified purchase | not documented | refund `providerId` + `saleTrackingCode` | yes, identical request only `[S1, SINGLE-SOURCE]` | not documented |
| Partial change | same | not documented | same, one id per change | same | not documented |

- **Partial change** takes the **refunded amount**, not the new total, and no cart `[S1,S3, CONFIRMED]`.
- Refunds are **delayed**: registered first, then polled `[S1]`.
- The original payment decides where the money goes; the request has no destination field `[S1]`.
- The inquiry response splits a refund into prepayment, cash and credit shares `[S1]`; how instalments are recalculated is not documented.
- Merchants must not hand any of a customer's allocated credit back as cash `[S7, SINGLE-SOURCE]`. Return money only through this refund call for credit purchases.
- Whether settlement to the merchant waits for the delivery report: **UNVERIFIED** (a lead, L1, says it does). Settlement timing and fees follow the contract `[S6,S9]`.
- Keep your own proof of delivery; Digipay's terms require it `[S10, SINGLE-SOURCE]`.

---

### 11. Adapter recommendations

The timings here are engineering choices, not Digipay values.

**HTTP:** 10 s timeout per call. Cache the token until `expires_in − 60` s; single-flight refresh.

**Verify inside the callback request:** on timeout, 5xx, unreadable body or `9011`, retry up to 3 times, 5 s apart (the plugin also waits 5 s `[S2]`), total under 60 s. Its retry only runs if `9011` arrives with HTTP 200, because it throws on any other status; retry on 422 too.

**Background job**

| Case | Behaviour |
|---|---|
| No validated callback stored | no API call; `pending` until 60 min after creation, then `failed` |
| Callback stored, verify never sent | verify at once, unless the order is already paid another way or no longer payable (then do not verify: the money returns) |
| Verify sent, no final answer (timeout, 5xx, unreadable body, `pending` or `retryable`) | every 1 min for 5 min, every 15 min to 24 h, then manual review. Never auto-fail |
| Refund pending | inquire at 1, 3, 7, 15 min, then hourly to 72 h, then manual |

Once an attempt is `failed`, the callback handler must not verify it (the payment then auto-reverses). Make the job's move to `failed` and the handler's `verifyAttemptedAt` write mutually exclusive (one conditional database update), so a payment cannot be failed while it is being verified.

**Store at creation:** `attemptId`, `providerId` (= attempt id), amount (IRR), `ticket`, `redirectUrl`, created time, cart sent.
**Store from callback, before verify:** `trackingCode`, `type`, `result`, `amount`, `isCredit`, `creditProvider`, `repaymentOption`, `rrn`, `psp`, `verifyAttemptedAt`. If this write fails, do not verify (the payment auto-reverses).
**Store from verify:** `amount`, `paymentGateway`, `fpName`, `additionalInfo`, `rrn`, `finalizeDate`.
**Store per refund, before sending:** `providerId`, `amount`, `saleTrackingCode`, `type`, every optional field. Resend byte-identical values. Suggested id: `<attemptId>-r-<newTotalIRR>` (full refund: `-r-0`); add `-2` only after a confirmed final failure. Keep the running refunded total.

**Redact in logs:** `Authorization`, `client_secret`, `password`, `username`, `access_token`, `refresh_token`, `cellNumber`, `maskedPan`, `hashedPan`, `bankAccount`, `destination`, `bankRefNumbers`, `customerName`, `ticket`, `redirectUrl`.

**Types:** keep `trackingCode` and `providerId` as strings; `trackingCode` exceeds JavaScript's safe integer range.

**Do not copy from the official plugin** `[S2]`: random refund `providerId` (`order___rand(1,1000)`), delivery report sent right after verify, no amount check on the verify response.

---

### 12. Problems for the consumer

| Consumer assumption | Failing case | Fix |
|---|---|---|
| Job needs only creation data | Verify succeeds at Digipay, response lost: job has no `trackingCode`; customer may hold a loan, merchant shows unpaid | persist callback data and pass it to the job; daily check of the merchant panel `[S6]` |
| Job can learn a payment's state | No status call: it cannot prove anything about a payment without a callback | rely on the 3-minute auto-reverse and a give-up time |
| `already-verified` comes from the provider | A repeated verify looks like the first success | derive it from your own record |
| Refund finishes within 5 tries / 15 min | Refund stays Pending longer | separate long-running poller |
| Partial refund gives new total | Digipay needs the amount to return; a rerun after success would compute 0 | persist each refund request and the running total |
| Refund and delivery need no payment data | Both need `trackingCode` and `type` | store them |
| Surcharge or discount per method | Breaks the equal-price rule `[S7]` | 0 % for Digipay |
| Mobile is optional | `cellNumber` is required at create | hide the method, or collect the mobile |
| Items have no brand / type | cart declares them | neutral values (section 9) |
| Ids are any string | `basketId` ≤ 30, `providerId` ≤ 100 | derive as above |
| Callback is one shape | POST or empty GET; no signature | accept both; trust only verify |
| Eligibility within 5 s | no call exists | list the method without it |

---

### 13. Critical facts

Evidence column: verbatim tokens from the source; prose is paraphrased, with at most one short sentence quoted per source. "§" = section number on the S1 page.

| # | Fact | Status | Evidence | Sources |
|---|---|---|---|---|
| F1 | Production base URL | CONFIRMED | `https://api.mydigipay.com/digipay/api` (§5) | S1,S2,S3 |
| F2 | Test host | SINGLE-SOURCE | `https://uat.mydigipay.info` (DPGateway.php l.48) | S2 |
| F3 | Test access procedure | NOT DOCUMENTED | «بدون هماهنگی، تراکنش واقعی را به‌عنوان تراکنش آزمایشی انجام ندهید» is all that is said | S8 |
| F4 | Login call | CONFIRMED | `oauth/token`, `grant_type=password`, `Basic` (§6) | S1,S2,S3 |
| F5 | Login body encoding | CONFLICT | `--form` vs `application/x-www-form-urlencoded` | S1,S2 |
| F6 | Token lifetime | SINGLE-SOURCE | `expires_in` 3599 (§6-1) | S1 |
| F7 | Refresh grant | CONFIRMED | `grant_type=refresh_token` (§6-2) | S1,S2 |
| F8 | Expired token → 401 | CONFIRMED | `401`; plugin `$responseCode == 401` | S1,S2 |
| F9 | Create call, type 11 | CONFIRMED | `tickets/business?type=11` | S1,S2,S3 |
| F10 | Headers | CONFIRMED | `Agent: WEB`, `Digipay-Version` | S1,S2,S3 |
| F11 | Create fields | CONFIRMED | `amount`, `cellNumber`, `providerId`, `callbackUrl` | S1,S2 |
| F12 | `providerId` ≤ 100 | SINGLE-SOURCE | 100 (table 6) | S1 |
| F13 | `basketId` ≤ 30 | SINGLE-SOURCE | 30 (table 7) | S1 |
| F14 | Cart item fields | CONFIRMED | `productCode`, `brand`, `productType`, `count` | S1,S2 |
| F15 | When cart is required | SINGLE-SOURCE | `Credit`, `BNPL` (§7-3) | S1 |
| F16 | Neutral cart values | SINGLE-SOURCE | `'brand' => ''`, `'productType' => 1` | S2 |
| F17 | Unit is IRR | CONFIRMED | `IRR` conversion in plugin; docs table 6 | S1,S2,S3 |
| F18 | Amount limits | NOT DOCUMENTED | — | — |
| F19 | Create success | CONFIRMED | `redirectUrl`, `status` 0 | S1,S2 |
| F20 | Page lifetime | NOT DOCUMENTED | — | — |
| F21 | Success callback is POST | CONFIRMED | `$_POST['trackingCode']` | S1,S2 |
| F22 | Cancel may be empty GET | SINGLE-SOURCE | `GET` (§8) | S1 |
| F23 | Callback fields | CONFIRMED | `result`, `amount`, `trackingCode`, `type` | S1,S2 |
| F24 | Callback signature | NOT DOCUMENTED | — | — |
| F25 | Type codes 11/5/13/24 | CONFIRMED | table 12; plugin option list | S1,S2 |
| F26 | Verify call and body | CONFIRMED | `purchases/verify?type=` | S1,S2,S3 |
| F27 | Verify `type` = callback type | CONFIRMED | `['type' => $digipayTicketType]` | S1,S2,S3 |
| F28 | 3-minute window, auto-reverse | CONFIRMED | «اگر Verify تا ۳ دقیقه پس از پرداخت موفق انجام نشود»; S3 comment says 3 minutes | S1,S3 |
| F29 | Auto-reverse releases loan and down payment per product | NOT DOCUMENTED | general statement only (§9) | S1 |
| F30 | Repeat verify is idempotent | SINGLE-SOURCE | `Idempotent`, `HTTP 200` (§9) | S1 |
| F31 | Verify returns `amount` | CONFIRMED | `$body['amount']` | S1,S3 |
| F32 | Success = 200 + status 0 | CONFIRMED | `getStatusCode() !== 200` | S1,S2,S3 |
| F33 | 9011 is unknown | CONFIRMED | `if ($status == 9011)` | S1,S2 |
| F34 | `paymentGateway` 3/4/10 | SINGLE-SOURCE | table 16 | S1 |
| F35 | Purchase status call | NOT DOCUMENTED | S11: `Digipay has no purchase inquiry` | S11 |
| F36 | Settle call | NOT DOCUMENTED | absent from §4 flow | S1 |
| F37 | Delivery call and fields | CONFIRMED | `purchases/deliver?type=` | S1,S2,S3 |
| F38 | `deliveryDate` epoch ms | CONFIRMED | `round(microtime(true) * 1000)` | S1,S2 |
| F39 | Delivery for 5 and 13 only | CONFIRMED | `['5', '13']` | S1,S2,S3 |
| F40 | Delivery deadline | NOT DOCUMENTED | — | — |
| F41 | Settlement waits for delivery | UNVERIFIED | blog claim | L1 |
| F42 | Repeat delivery: 200, no change | SINGLE-SOURCE | `HTTP 200` (§10) | S1 |
| F43 | Refund call and fields | CONFIRMED | `refunds?type=`, `saleTrackingCode` | S1,S2,S3 |
| F44 | Refund types 0/11/5/13 | CONFIRMED | §11 table; plugin option list | S1,S2 |
| F45 | Refund type for 24 | SINGLE-SOURCE | ask support (§11) | S1 |
| F46 | Partial refunds, sum ≤ purchase | CONFIRMED | `Partial Refund`; `supportsPartialRefunds` | S1,S3 |
| F47 | Refund 200 = registered only | SINGLE-SOURCE | `Pending` (§11) | S1 |
| F48 | Refund repeat by `providerId` | SINGLE-SOURCE | `6024` (§11) | S1 |
| F49 | Inquiry method | CONFLICT | `GET` vs `'post'` | S1; S4,S5,S11,S12 |
| F50 | Refund status 0/1/2 | CONFIRMED | `case "2"` = pending | S1,S11 |
| F51 | Refund window, time to final | NOT DOCUMENTED | — | — |
| F52 | Refund before delivery | NOT DOCUMENTED | — | — |
| F53 | Refund effect on instalments | NOT DOCUMENTED | — | — |
| F54 | No cash back from credit | SINGLE-SOURCE | no part of allocated credit is returned as cash | S7 |
| F55 | Manual reverse | CONFLICT | absent in S1; `/reverse` in code | S1; S3,S4,S5,S11,S12 |
| F56 | Eligibility call | NOT DOCUMENTED | — | — |
| F57 | Equal cash and credit price | SINGLE-SOURCE | quoted in section 9 | S7 |
| F58 | IP / domain / Referer registration | NOT DOCUMENTED | — | — |
| F59 | Call by host name, whitelist | SINGLE-SOURCE | `FQDN` (§5) | S1 |
| F60 | Credentials from panel/support | CONFIRMED | `client_id`, `client_secret` | S1,S2,S6 |
| F61 | Plan selection by request | NOT DOCUMENTED | — | — |
| F62 | Repeating create with identical data | NOT DOCUMENTED | only the different-data case has a code (`9008`) | S1 |
| F63 | HTTP codes, body result codes and meanings | SINGLE-SOURCE (`9011` confirmed, F33) | tables in §13 | S1 |
| F64 | Success callback body is form-encoded | SINGLE-SOURCE | `$_POST` | S2 |
| F65 | Failure sends `result=FAILURE` | SINGLE-SOURCE | `FAILURE` (§8) | S1 |
| F66 | Purchase type `0` = IPG | SINGLE-SOURCE | `value="0"` … `IPG` | S2 |

---

### 14. Open items

Run commands yourself; they were not run. Prefer the test host. On production they move real money.

```bash
export DP_BASE=https://uat.mydigipay.info/digipay/api   # prod: https://api.mydigipay.com/digipay/api
export DP_CLIENT_ID=... DP_CLIENT_SECRET=... DP_USERNAME=... DP_PASSWORD=...

curl -sS -i -X POST "$DP_BASE/oauth/token" -u "$DP_CLIENT_ID:$DP_CLIENT_SECRET" \
  --form-string "username=$DP_USERNAME" --form-string "password=$DP_PASSWORD" \
  --form-string "grant_type=password"
export TOKEN=...   # access_token from the answer

dp() { curl -sS -i -H "Authorization: Bearer $TOKEN" -H 'Agent: WEB' \
  -H 'Digipay-Version: 2022-02-02' -H 'Content-Type: application/json; charset=UTF-8' "$@"; }

# create
dp -X POST "$DP_BASE/tickets/business?type=11" -d '{"amount":<IRR>,"cellNumber":"<09...>",
 "providerId":"<unique>","callbackUrl":"<https url>","basketDetailsDto":{"basketId":"<=30>",
 "items":[{"productCode":"1","brand":"","productType":1,"count":1}]}}'
```

Ordered by possible harm.

| # | Item | Safe default | How to settle |
|---|---|---|---|
| 1 | F29 auto-reverse frees loan and down payment | reconcile panel daily | Pay by BNPL, do not verify, check the buyer's account after 10 min. Question Q1 |
| 2 | F30 repeat verify, and for how long | after an unanswered verify never auto-fail | **V** below, twice, 1 h apart. Q2 |
| 3 | F48 refund repeat safety | inquire before re-POST | **R** below, twice; then once with another `amount` (expect `6024`) |
| 4 | F35 status call | persist callback data | Q3 |
| 5 | Verify after window; mismatched pair (scenario 6) | check response `providerId` and `amount` | **V** after 5 min; **V** with another purchase's `providerId` |
| 6 | F52 refund before delivery | on refusal stop and ask support; never report a false delivery | **R** on an undelivered BNPL purchase. Q4 |
| 7 | F40, F41 delivery deadline and settlement hold | send on delivery day | Q5 |
| 8 | F53, F51 instalments, refund time | tell customers no fixed time | **I** below; Q6 |
| 9 | F45 refund type for 24 | manual refund | Q7 |
| 10 | F57 surcharge | 0 % | Q8 |
| 11 | F20 page lifetime | 60 min give-up | create, open `redirectUrl` after 10, 30, 60 min. Q9 |
| 12 | F18, F61 limits and plans | handle create errors | create with tiny and huge `amount`. Q9 |
| 13 | F58 registrations | fixed egress IP, one domain | Q10 |
| 14 | F2, F3 test access | do not test with customers' money | Q11 |
| 15 | F49 inquiry method | GET | **I** with `-X POST` and without |
| 16 | F55 manual reverse | do not use | Q12 |
| 17 | F5, F6 login encoding, lifetime | multipart; trust `expires_in` | login command above; repeat with `--data-urlencode` |
| 18 | F12, F13, F15, F16 field limits and cart rules | respect limits; send plugin values | create with a 31-char `basketId`; create without `brand`/extra fields |
| 19 | F63 code meanings | unknown or odd code → `retryable`, never `failed` | provoke errors in test; Q13 |
| 20 | F47 refund 200 is only registration | treat as `pending` until inquiry says 0 | **R**, then **I** |
| 21 | F42 repeated delivery | send correct data once | deliver twice with different `products`. Q5 |
| 22 | F62 create repeated | new `providerId` per attempt | run create twice with the same body |
| 23 | F22 cancel as empty GET; F24 no signature | empty return → `pending`; trust only verify | cancel on the payment page and log method and body. Q14 |
| 24 | F56 eligibility call | list the method without a remote check | Q15 |
| 25 | F36 settle call | verify is final | Q16 |
| 26 | F34, F54, F59 | never decide on `paymentGateway`; refund only by API; call by host name | observe in test; Q16 |
| 27 | F64 callback encoding, F65 failure value | accept urlencoded, multipart and JSON; anything but a validated success is not verified when it says `FAILURE` | log one success and one refusal. Q14 |
| 28 | F66 type `0`; wallet callback possibly without `type` | verify and refund with the `type` received; no delivery report for `0` | pay by wallet and by bank card inside Digipay; read both callbacks. Q17 |

```bash
# V (verify)
dp -X POST "$DP_BASE/purchases/verify?type=<type>" -d '{"trackingCode":"<tc>","providerId":"<pid>"}'
# R (refund)
dp -X POST "$DP_BASE/refunds?type=<type>" -d '{"providerId":"<refund-id>","amount":<IRR>,"saleTrackingCode":"<tc>"}'
# I (refund inquiry)
dp "$DP_BASE/refunds/<refund-id>?type=<type>"
```

**Questions for Digipay support (ready to send, Persian)**

- **Q1.** اگر خرید BNPL یا اعتباری در مهلت ۳ دقیقه Verify نشود، اعتبار تخصیصی و پیش‌پرداخت مشتری به‌طور کامل و خودکار برمی‌گردد؟ در چه مدت؟
- **Q2.** فراخوانی مجدد Verify تا چه زمانی داده‌های موفق قبلی را برمی‌گرداند؟
- **Q3.** آیا سرویسی برای استعلام وضعیت خرید با providerId (بدون Callback) وجود دارد؟
- **Q4.** آیا Refund خرید اعتباری/BNPL پیش از ثبت Delivery مجاز است؟
- **Q5.** مهلت ثبت Delivery چقدر است؟ آیا تسویه با پذیرنده تا ثبت آن متوقف می‌ماند و پس از مهلت چه اتفاقی می‌افتد؟
- **Q6.** حداکثر زمان نهایی شدن Refund و مهلت مجاز ثبت آن چقدر است؟ Refund جزئی چه اثری بر اقساط و پیش‌پرداخت دارد؟
- **Q7.** برای خرید با type=24 (CREDIT-CARD) مقدار type در Refund چیست؟
- **Q8.** آیا افزودن کارمزد یا تخفیف مخصوص روش پرداخت دیجی‌پی مجاز است؟
- **Q9.** حداقل و حداکثر مبلغ هر روش، مدت اعتبار redirectUrl و امکان تعیین تعداد اقساط در درخواست تیکت چیست؟
- **Q10.** آیا ثبت IP سرور، دامنه یا آدرس callback لازم است؟ آیا دسترسی API فقط از IP ایران ممکن است؟
- **Q11.** دسترسی محیط تست (uat) و کاربر/مشتری آزمایشی را چطور دریافت کنیم؟ آیا فایل OpenAPI/Swagger ارائه می‌دهید؟
- **Q12.** آیا سرویس `/reverse` هنوز پشتیبانی می‌شود؟ برای کدام روش‌ها و با چه مهلتی؟
- **Q13.** کدام کدهای خطای Verify قطعی هستند (مبلغ برمی‌گردد) و کدام‌ها باید دوباره تلاش شوند؟
- **Q14.** آیا Callback امضا یا روشی برای اعتبارسنجی مبدأ دارد؟ در انصراف و رد اعتبار دقیقاً چه متد و فیلدهایی ارسال می‌شود؟
- **Q15.** آیا سرویسی برای بررسی امکان خرید اعتباری مشتری پیش از ایجاد تیکت وجود دارد؟
- **Q16.** آیا پس از Verify (و Delivery) مرحله‌ی تسویه‌ی جداگانه‌ای لازم است؟ مقدار `paymentGateway` چه کاربردی برای پذیرنده دارد؟
- **Q17.** آیا پرداخت با کارت بانکی در UPG با type=0 در Callback برمی‌گردد؟ آیا در پرداخت کیف پول، فیلد type همیشه ارسال می‌شود؟

(S13, a third-party test double, mentions a Digipay swagger; no official copy was found.)

**Not opened or left out:** `https://merchant.mydigipay.com/`; `https://docs.mydigipay.com/upg.html` (older official documentation host: access refused or unreachable, so not read and not used); any live API call; the merchant panel and contract; non-PHP files of the plugin; S10 was read only for merchant-related paragraphs; Digipay's insurance and vehicle APIs linked from S1.

---

### 15. Sources

All accessed 2026-12-30.

| Id | Title / publisher | Version, commit, date | Grade | URL |
|---|---|---|---|---|
| S1 | مستندات پلتفرم پذیرندگان دیجی‌پی (UPG) / Digipay | no version or date shown | A | https://www.mydigipay.com/developers/docs/upg/ |
| S2 | WooCommerce gateway plugin / Digipay | 1.7.2; archive modified 2026-10-19 | B | https://www.mydigipay.com/api/website/proxy/get-file/public/2026/10/wp-digipay-V1.7.2.zip |
| S3 | shetabit/multipay, `src/Drivers/Digipay` | `059df38`, 2026-12-27 | C | https://github.com/shetabit/multipay |
| S4 | ebrahimsalahi/digipay-php | `183810a`, 2026-06-21 | C | https://github.com/ebrahimsalahi/digipay-php |
| S5 | digipay-nodejs-sdk (npm, author rezamadani) | 1.0.4, 2026-10-05; says it read S1 on 2026-10-03 | C | https://registry.npmjs.org/digipay-nodejs-sdk/-/digipay-nodejs-sdk-1.0.4.tgz |
| S6 | Business academy FAQ / Digipay | undated | A (non-technical) | https://www.mydigipay.com/academy/faq/ |
| S7 | Five legal points of cooperating with Digipay / Digipay | 2025-08-04, modified 2025-09-09 | A (non-technical) | https://www.mydigipay.com/academy/%D9%85%D9%87%D9%85%D8%AA%D8%B1%DB%8C%D9%86-%D9%86%DA%A9%D8%A7%D8%AA-%D8%AD%D9%82%D9%88%D9%82%DB%8C-%D9%87%D9%85%DA%A9%D8%A7%D8%B1%DB%8C-%D8%AF%DB%8C%D8%AC%DB%8C%D9%BE%DB%8C-%D8%A8/ |
| S8 | UPG integration article / Digipay | 2025-09-29 | A (non-technical) | https://www.mydigipay.com/academy/digipay-upg-integration/ |
| S9 | Gateway registration article / Digipay | undated | A (non-technical) | https://www.mydigipay.com/academy/registration-digipay-payment-gateway/ |
| S10 | Terms of use of Digipay services | undated | A (legal) | https://www.mydigipay.com/rules/ |
| S11 | amiranmanesh/payvand, `gateway/digipay` | `621c989`, 2026-11-05 | C | https://github.com/amiranmanesh/payvand |
| S12 | eamirgh/digipay-laravel | `2e8b4c7`, 2026-10-31 | C | https://github.com/eamirgh/digipay-laravel |
| S13 | 47vigen/fakeGateway (test double) | `565bfe6`, 2026-12-26 | C | https://github.com/47vigen/fakeGateway |
| S14 | Business academy education feed (marketing) / Digipay | feed | A (non-technical) | https://www.mydigipay.com/academy/category/education/feed/ |
| L1 | Instalment payment for online stores / Shopiran blog | 1405-07-28 | Lead | https://shopiran.app/blog/installment-payment-online-store |

---

## پیوست B: SnappPay (مشخصات کامل)

**Scope and reading choices.** Product researched: SnappPay online credit / instalment purchase on the merchant's own site ("self-CMS" API): `INSTALLMENT`, `POSTPAID`, `FINANCING`. Payment links, social-network selling, in-store sales and the WooCommerce / PrestaShop plugins are out. The six consumer results apply to payment confirmation as written; for refunds `cancelled` = refund completed; for the delivery report `paid` = report accepted. "Paid" is read as **finalised** (status `SETTLE` with a matching amount), not merely verified.

**Legend.** `[S1, CONFIRMED]` = source id (section 15) and status. CONFIRMED = an official document plus one agreeing third-party code base that is separate from it (S7, S8 or S9). Repositories that say they were written from the documentation and never run do not confirm anything. SINGLE-SOURCE = one official source. UNVERIFIED = third-party only, or an inference. CONFLICT and NOT DOCUMENTED as named. CONSTRUCTED = example built by the researcher. No SnappPay API was called and no credential was used; all behaviour comes from documents and code.

---

### 1. Verdict

**READY WITH LIMITS.** Access: **PUBLIC** (API documentation v2.1 is open; live use needs a merchant contract, issued credentials, an IP allow-list and a demo review).

- Buildable now: token, eligibility, create, redirect, callback, verify, settle, status, full cancel, partial update.
- Good for your design: status is queryable with only `paymentToken`, which you hold from creation.
- **Surcharge is forbidden** by SnappPay's merchant rules. Refuse a surcharge for this method.
- Not documented: verify time limit, payment-page lifetime, repeat behaviour of settle/cancel/update, current error-code list, production and stage base URLs.
- No delivery-report API.
- A lost callback cannot be recovered with documented calls unless you also persist that an `OK` return arrived; the money then goes back to the customer.

---

### 2. Flow

| # | Step | Who | Deadline |
|---|---|---|---|
| 1 | Get OAuth token `POST /api/online/v1/oauth/token` | server | lifetime 3600 s `[S1, CONFIRMED]` |
| 2 | Eligibility `GET /api/online/offer/v1/eligible?amount=` while listing methods | server | your 5 s limit |
| 3 | Create `POST /api/online/payment/v1/token`; store `paymentToken`, `transactionId`, amount, time | server | none documented |
| 4 | Redirect browser to `paymentPageUrl` | browser | page lifetime `[S1, NOT DOCUMENTED]` |
| 5 | Customer signs in and confirms on SnappPay | customer | not documented |
| 6 | Browser returns to `returnURL` with a **POST** (`transactionId`, `state`, `amount`) | browser | — |
| 7 | If `state=OK`: `POST …/verify` once | server | "limited time", not stated; otherwise money returns to the customer `[S1, SINGLE-SOURCE]` |
| 8 | `POST …/settle` (mandatory) | server | immediately; older document says by end of day `[S6, SINGLE-SOURCE]` |
| 9 | `GET …/status` to prove `SETTLE` and amount, then record `paid` | server | 30 s request timeout is a choice |
| 10 | Refunds: `POST …/cancel` (full) or `POST …/update` (partial), only after settle | server | time limit not documented |

---

### 3. Environments and credentials

| Environment | Base URL | Status |
|---|---|---|
| Production | the "Production Base URL" shown in the merchant portal; third-party code uses `https://api.snapppay.ir` | value: `[S9,S10,S11, UNVERIFIED]` |
| Stage (test) | issued by SnappPay. Public code disagrees: `https://api.snapppay.dev` (S11) and `https://fms-gateway-staging.apps.public.teh-1.snappcloud.io` (S7 default) | `[CONFLICT]`; use the value SnappPay gives you |

Stage access is issued first. Production access follows the pre-demo and demo sessions `[S1, SINGLE-SOURCE]`.

| Credential | Format | Secret | Where from |
|---|---|---|---|
| Base URL | https URL | no | portal / activation message `[S4, SINGLE-SOURCE]` |
| `client_id` | string | no | portal → «توسعه فنی» → «دسترسی‌های فنی» `[S4, SINGLE-SOURCE]` |
| `client_secret` | string | **yes** | same page, generated on request; regenerating disables the old one `[S4, SINGLE-SOURCE]` |
| `username` | string | no | same page |
| `password` | string | **yes** | same as `client_secret` |

**Test values.** No public test credentials or test customer. On stage, eligibility must answer `false` below 4,000 toman and above 10,000,000 toman `[S1, SINGLE-SOURCE]`, so test with 40,000–100,000,000 rials.

**Merchant setup** (before any call works):
- Register the server's egress IP. Every call, including the token call, is rejected from unlisted IPs `[S1, CONFIRMED]`. At most 3 active IPs `[S3,S5, SINGLE-SOURCE]`. An unlisted IP shows as cURL error 52 (empty reply) `[S3, SINGLE-SOURCE]`.
- Register the callback URL; it must start with `https://` `[S3, SINGLE-SOURCE]`.
- Register the sitemap URL and submit the activation form (business step) `[S3, SINGLE-SOURCE]`.

---

### 4. Operations

**Envelope** (all calls except OAuth) `[S1, CONFIRMED]`:
success `{"successful":true,"response":{…}}`; failure (HTTP 4xx/5xx) `{"successful":false,"errorData":{"errorCode":…,"message":"…","data":null}}`.
Treat success as: HTTP 2xx **and** `successful === true` **and** `response` is an object.

All examples below are **CONSTRUCTED** from the documented shapes; values are invented.

#### 4.1 Token

`POST {base}/api/online/v1/oauth/token`
Headers: `Authorization: Basic base64(client_id:client_secret)`, `Content-Type: application/x-www-form-urlencoded`

| Field | Value |
|---|---|
| `grant_type` | `password` |
| `scope` | `online-merchant` |
| `username`, `password` | merchant values |

Response (no envelope): `access_token`, `token_type` (`bearer`), `expires_in` (3600), `scope`, `iat`, `jti` `[S1, CONFIRMED]`.

```
200 {"access_token":"eyJhbGciOiJ...","token_type":"bearer","expires_in":3600,"scope":"online-merchant","iat":1798668000,"jti":"ogYjKGgZACeJ"}
401 {"error":"unauthorized","error_description":"Bad credentials"}
```

The error body shape is **not documented** (assumed OAuth-style: `error`, `error_description`). Documented causes: wrong encoding of client id/secret → "Unauthorized"; unlisted IP → "Access Denied" `[S1, SINGLE-SOURCE]`.
**Repeat:** safe. **Timeout:** 10 s (choice). **Caching:** the document says not to cache the token `[S1, SINGLE-SOURCE]`; take a fresh one per request handler or job run.

#### 4.2 Eligibility

`GET {base}/api/online/offer/v1/eligible?amount={IRR}[&paymentMethodTypes=INSTALLMENT,FINANCING]`
Header: `Authorization: Bearer {token}`

| Query | Required | Value |
|---|---|---|
| `amount` | yes | integer rials |
| `paymentMethodTypes` | no | `POSTPAID`, `INSTALLMENT`, `FINANCING`; omit to show all enabled |

Response: `eligible` (boolean), `title_message`, `description` `[S1, CONFIRMED]`.

```
200 {"successful":true,"response":{"eligible":true,"title_message":"پرداخت در ۴ قسط با اسنپ‌پی","description":"۴ قسط ۹۲۵٬۰۰۰ ریالی، بدون کارمزد"}}
400 {"successful":false,"errorData":{"errorCode":1000,"message":"Server internal error","data":null}}
```

**Repeat:** safe. **Timeout:** 2 s for token + 2.5 s for this call (choice, to fit 5 s).

#### 4.3 Create payment

`POST {base}/api/online/payment/v1/token`
Headers: `Authorization: Bearer …`, `Content-Type: application/json`

| Field | Type | Required | Notes |
|---|---|---|---|
| `amount` | int (IRR) | yes | final order amount (section 7) |
| `discountAmount` | int | yes | send `0` if none |
| `externalSourceAmount` | int | yes | part paid from your wallet / gift card; `0` for you |
| `mobile` | string | yes | `+989xxxxxxxxx` (format from third-party code) |
| `returnURL` | string | yes | must match the registered address |
| `transactionId` | string | yes | your unique id, rule below |
| `cartList` | array | yes | section 9 |
| `paymentMethodTypeDto` | string | see note | `INSTALLMENT` |
| `forcedPaymentMethodTypes` | array | no | needs activation by SnappPay |

Note on `paymentMethodTypeDto`: v1.7 marks it mandatory, the v2.1 parameter table omits it, current third-party code still sends it `[S6,S7,S8,S9 vs S1, CONFLICT]`. Send it.

**`transactionId` rule** `[S1, SINGLE-SOURCE]`: unique in your system; 5–10 digits, or, if longer than 10, it must contain a letter. Every cart tab needs its own value. A maximum length is not documented.

Response: `paymentToken`, `paymentPageUrl` `[S1, CONFIRMED]`.

```
POST body
{"amount":3700000,"discountAmount":0,"externalSourceAmount":0,"paymentMethodTypeDto":"INSTALLMENT",
 "mobile":"+989120000000","returnURL":"https://merchant.example/payment/callback/0f3c9a1e-7b2d-4c55-9a61-2f4b8d0e6c11",
 "transactionId":"T0f3c9a1e7b2d4c559a612f4b8d0e6c11",
 "cartList":[{"cartId":1,"totalAmount":3700000,"shippingAmount":0,"taxAmount":0,"isShipmentIncluded":true,"isTaxIncluded":true,
   "cartItems":[{"id":101,"name":"کالای A","category":"general","count":2,"amount":1500000,"commissionType":100},
                {"id":102,"name":"کالای B","category":"general","count":1,"amount":700000,"commissionType":100}]}]}

200 {"successful":true,"response":{"paymentToken":"spp_9f2c1e","paymentPageUrl":"https://payment.example/p?token=spp_9f2c1e"}}
409 {"successful":false,"errorData":{"errorCode":1008,"message":"Transaction is duplicated","data":null}}
```

**Repeat:** the same `transactionId` is rejected (`1008`) `[S6, SINGLE-SOURCE]`; a retry after a lost response needs a new `transactionId`. **Timeout:** 15 s (choice). A lost response is harmless: the customer never receives the page, so cannot pay.

#### 4.4 Verify

`POST {base}/api/online/payment/v1/verify`, body `{"paymentToken":"…"}`
Response: `transactionId` only. **No amount** is documented `[S1, SINGLE-SOURCE]`; one library reads an `amount` here (S10). Do not rely on it.

```
200 {"successful":true,"response":{"transactionId":"T0f3c9a1e7b2d4c559a612f4b8d0e6c11"}}
400 {"successful":false,"errorData":{"errorCode":1011,"message":"Invaid transaction status","data":null}}
```

**Repeat:** call once per payment `[S1, SINGLE-SOURCE]`; the documented exception is: after a timeout, if status is `PENDING`, call it again `[S1, SINGLE-SOURCE]`. **Timeout:** 30 s, then status `[S1, SINGLE-SOURCE]`.

#### 4.5 Settle

`POST {base}/api/online/payment/v1/settle`, body `{"paymentToken":"…"}`
Response: `transactionId`.

```
200 {"successful":true,"response":{"transactionId":"T0f3c9a1e7b2d4c559a612f4b8d0e6c11"}}
400 {"successful":false,"errorData":{"errorCode":1011,"message":"Invaid transaction status","data":null}}
```

Mandatory for every verified payment `[S1, CONFIRMED]`. On `successful:false` or no answer: status; if `VERIFY`, settle again; if `SETTLE`, done `[S1, SINGLE-SOURCE]`. **Timeout:** 30 s (choice).

#### 4.6 Status

`GET {base}/api/online/payment/v1/status?paymentToken={token}`
Response: `transactionId`, `status`, `amount` `[S1, SINGLE-SOURCE]`. Values: `PENDING`, `VERIFY`, `SETTLE`, `CANCEL`, `REVERT` `[S1, CONFIRMED]`.

```
200 {"successful":true,"response":{"transactionId":"T0f3c9a1e7b2d4c559a612f4b8d0e6c11","status":"SETTLE","amount":3700000}}
401 {"successful":false,"errorData":{"errorCode":1003,"message":"Invalid token","data":null}}
```

The meaning of `amount` is not described. It is assumed to be the current order amount in rials. **Repeat:** safe. **Timeout:** 10 s (choice).

#### 4.7 Revert (not needed in your flow)

`POST {base}/api/online/payment/v1/revert`, body `{"paymentToken":"…"}`. Returns a verified or pending payment's money; impossible after settle. SnappPay says not to implement it unless its support asks `[S1, SINGLE-SOURCE]`.

```
200 {"successful":true,"response":{"transactionId":"T0f3c…"}}
400 {"successful":false,"errorData":{"errorCode":1011,"message":"Invaid transaction status","data":null}}
```

#### 4.8 Cancel (full refund)

`POST {base}/api/online/payment/v1/cancel`, body `{"paymentToken":"…"}`; response `transactionId`. Only after settle; irreversible; implementation mandatory `[S1, CONFIRMED]`.

```
200 {"successful":true,"response":{"transactionId":"T0f3c9a1e7b2d4c559a612f4b8d0e6c11"}}
400 {"successful":false,"errorData":{"errorCode":1011,"message":"Invaid transaction status","data":null}}
```

**Repeat:** behaviour not documented. Always read status first; `CANCEL` means done. **Timeout:** 30 s (choice).

#### 4.9 Update (partial refund)

`POST {base}/api/online/payment/v1/update`

| Field | Notes |
|---|---|
| `paymentToken` | from creation |
| `amount` | **new total** (not the refund amount); must be lower than the current total `[S1, CONFIRMED]` |
| `cartList` | full new cart; a fully removed product is removed from the list `[S1, SINGLE-SOURCE]` |
| `discountAmount`, `externalSourceAmount` | as at creation, recomputed |
| `paymentMethodTypeDto` | `INSTALLMENT` (same conflict as 4.3) |

Response: `transactionId`. Mandatory for shops with multi-item carts `[S1, SINGLE-SOURCE]`.

```
200 {"successful":true,"response":{"transactionId":"T0f3c9a1e7b2d4c559a612f4b8d0e6c11"}}
400 {"successful":false,"errorData":{"errorCode":1011,"message":"Invaid transaction status","data":null}}
```

**Repeat:** not documented. The request carries an absolute new total, so a second identical request cannot subtract twice; SnappPay may reject it as "not lower". **Timeout:** 30 s (choice).

---

### 5. Callback

| Item | Value |
|---|---|
| Method | **POST** form to `returnURL` `[S1, CONFIRMED]` |
| `transactionId` | the value you sent |
| `state` | `OK` or `FAILED` `[S1, CONFIRMED]` |
| `amount` | rials |
| Signature | none `[S1, NOT DOCUMENTED]` |
| `paymentToken` | not listed as a parameter; use your stored one |

Rules:
1. Treat the body as untrusted. Load the attempt by `attemptId` from the path; require posted `transactionId` = stored value. Otherwise do nothing and answer as for an unknown page.
2. Never use posted `amount` or any posted token as the reference. If posted `amount` differs from the stored one, do not verify from this request; return `retryable` and let the job resolve it.
3. `state=OK` → take the per-attempt lock → verify → settle → status.
4. `state` not `OK` → do not verify. Read status: `SETTLE` → `paid`; `VERIFY` → settle; `PENDING` or `REVERT` → `failed`; `CANCEL` → `cancelled`; status unreadable → `retryable`. If an earlier verify for this attempt has an unknown outcome, never answer `failed` from a `PENDING`; answer `retryable`.
5. The document's callback table says `FAILED` needs a revert, while its revert chapter says revert need not be implemented `[S1, CONFLICT]`. Do not revert: an unverified payment returns to the customer by itself.
6. The POST is cross-site: `SameSite=Lax` cookies are not sent. Exempt the route from CSRF protection and do not depend on the session. Answer with `303` to your result page.
7. Query strings or extra path segments in `returnURL`: the rule is an exact match with the registered base address `[S1, SINGLE-SOURCE]`. Whether your per-attempt path passes is not stated (open item).

---

### 6. Code map

Error codes come from the older official document v1.7 (the v2.1 page lists none) `[S6, SINGLE-SOURCE]`. **Design rule: an error code never produces a final payment result; status does.**

| Code (HTTP) | Original message | Meaning | Create | Verify / settle | Status call | Cancel / update |
|---|---|---|---|---|---|---|
| 1000 (500) | Server internal error | provider fault | retryable | retryable → read status | retryable | retryable → read status |
| 1003 (401) | Invalid token | access token bad or expired | new token, resend once, then retryable | same | same | same |
| 1008 (409) | Transaction is duplicated | `transactionId` used | failed (new attempt) | retryable | retryable | retryable |
| 1011 (400) | Invaid transaction status | operation not allowed in this state | failed | read status; status decides | retryable | read status; status decides |
| 1013 (401) | Venture is blocked | merchant blocked | failed + alert | retryable + alert | retryable + alert | retryable + alert |

Codes seen only in one third-party client (S11), unconfirmed; its meaning of 1011 ("timeout") contradicts the row above `[CONFLICT]`:

| Code | Claimed meaning | Handling |
|---|---|---|
| 1005 | invalid request | create: failed; elsewhere: retryable + alert |
| 1007 | transaction not found | create: failed; elsewhere: retryable + manual |
| 1009 | invalid state transition | read status |
| 1036 | duplicate `transactionId` | as 1008 |
| 1042 | update amount too high | read status; if not already applied: retryable + manual |
| 1048 | customer not eligible | create: failed |
| 1051 | invalid or expired `paymentToken` | create: failed; elsewhere: retryable + manual |
| 1053 | another transition in progress | retryable after a few seconds |
| 1078 | order used a SnappPay voucher; partial update forbidden | update: retryable + manual (full cancel only) |

Transport and unknowns:

| Condition | Create | Verify / settle | Status | Cancel / update |
|---|---|---|---|---|
| Unknown code, or `successful:false` | retryable (new attempt) | read status | retryable | read status |
| HTTP 5xx | retryable (new attempt) | read status | retryable | read status |
| Timeout / connection reset | retryable (new attempt) | read status | retryable | read status |
| Unreadable or unexpected body | retryable (new attempt) | read status | retryable | read status |
| Token call fails | retryable | retryable | retryable | retryable |

Status value → result (only after `transactionId` matches):

| `status` | Payment confirmation | Full refund | Partial refund |
|---|---|---|---|
| `SETTLE`, amount matches | `paid`; `already-verified` if you had already recorded it | retryable (not cancelled yet) | `amount` = new total → cancelled (done); higher → retryable; lower → retryable + manual |
| `SETTLE`, amount differs or missing | retryable + manual | — | as above |
| `VERIFY` | settle; until then pending | retryable | retryable |
| `PENDING` | job: pending, failed after 24 h · `OK` return: verify, else retryable · `FAILED` return: failed | retryable + manual | retryable + manual |
| `REVERT` | failed | cancelled | cancelled + alert |
| `CANCEL` | cancelled | cancelled | cancelled + alert |
| other | retryable + alert | retryable | retryable |

---

### 7. Money

- Unit: **rials** (IRR), integers `[S1, CONFIRMED]`. IRT input × 10. Reject non-integers.
- Cart total = Σ(`count` × `amount`) + shipping (only if not already included) + tax (only if not included) `[S1, SINGLE-SOURCE]`.
- `amount` = Σ cart totals − `discountAmount` − `externalSourceAmount` `[S1, SINGLE-SOURCE]`.
- **Proof of amount:** verify returns none; status returns `amount` `[S1, SINGLE-SOURCE]`. Record `paid` only for `SETTLE` with `amount` equal to what you sent.
- Price rule: the SnappPay price must equal the cash price; any fee or extra amount for paying with SnappPay is forbidden, and the whole order must be paid through this gateway `[S2, SINGLE-SOURCE]`.
- Commission is deducted from your payout; payout takes about 1–5 Jalali months by contract `[S5, SINGLE-SOURCE]`.
- Production minimum and maximum amounts: not documented. Use eligibility.

---

### 8. Scenarios

| # | Scenario | Handling | Result |
|---|---|---|---|
| 1 | Success, callback, verify ok | verify → settle → status `SETTLE` + amount | paid |
| 2 | Customer cancels / credit refused | `state=FAILED`; status `PENDING`/`REVERT`; no verify, no revert | failed |
| 3 | Paid, callback never arrives | job: status `PENDING`; no verify; after 24 h give up. The unverified money returns to the customer `[S1]` | pending, then failed |
| 4 | Verify times out after processing | status `VERIFY` → settle → status; still `PENDING` → verify once more (documented) | paid / retryable |
| 5 | Callback twice / concurrent verifies | per-attempt lock; second request reads status; `SETTLE` → no verify call | already-verified |
| 6 | Forged callback / other payment's ids | `transactionId` must match the stored one; only the stored `paymentToken` is used | no state change |
| 7 | Different or missing amount | callback: do not verify from it. Status: never mark paid | retryable + manual |
| 8 | Verify ok, settle fails | status `VERIFY` → return pending; the job settles again | pending → paid |
| 9 | Job asks while customer is on the page | `PENDING`: no verify | pending |
| 10 | Job asks after deadline (24 h, a choice) | `PENDING` → failed (never verified, so the money returns). `REVERT` → failed; `VERIFY` → settle; `SETTLE` → paid | failed / paid |
| 11 | Token expires between calls | 401 / 1003 → new token, resend once. Assumption: a 401 request was not processed | continues |
| 12 | Surcharge / discount so items do not add up | surcharge: refuse to offer or create. Discount: `discountAmount` (see section 9) | — |
| 13 | Full cancel before settle / after settle / after delivery | before settle cannot occur for a paid attempt (paid = `SETTLE`); after settle: cancel; after delivery: cancel, no restriction documented | cancelled |
| 14 | Partial, second partial, full | update(new total 1) → update(new total 2, lower) → cancel. Never update to 0 | cancelled |
| 15 | Cancel / update times out, runs again | status first: `CANCEL` or target amount → done. Resend only when status shows it was not applied: a cancel ends the whole order and an update carries an absolute total. That a repeat is rejected, not applied twice, is not documented (F24) | cancelled / retryable |
| 16 | Refund still unconfirmed after 15 min | the API has no "refund pending" state; alert, finish in the merchant portal; never pay the customer directly `[S13]` | retryable + manual |
| 17 | Delivery report missing / late / twice | no API: accept and do nothing | paid |

**Choice for scenario 3.** The job does not verify a payment for which no `OK` return is known. Gain: no undocumented call, and no late loan when the customer has already retried or paid another way. Cost: a lost callback loses the sale. Alternative (opt-in): verify from the job after about 10 minutes. It recovers those sales, but its effect on an unpaid token is **not documented** (UNVERIFIED); prove it on stage first.

---

### 9. Credit and cart

**Eligibility.** Input: amount only (no mobile, national code or items) `[S1, CONFIRMED]`. Required behaviour: show the returned title on the first line and the description below, unchanged; hide the method when `eligible` is false; call again after every price change; never compute instalments yourself `[S1, SINGLE-SOURCE]`. On error or timeout: hide the method.

**Customer data.** `mobile` at creation. Nothing else.

**Plans.** `INSTALLMENT`, `POSTPAID` (pay at month end), `FINANCING`. The customer chooses on SnappPay. Restricting them (`forcedPaymentMethodTypes`) needs activation; it is mandatory if you implement month-end payment `[S1, SINGLE-SOURCE]`.

**Cart rules.**

| Field | Rule |
|---|---|
| `cartId` | integer; `1` |
| `cartItems[].id` | integer in the documented sample. Send your id if it is a safe integer, else a stable 31-bit hash of it (string ids are UNVERIFIED) |
| `name` | item title |
| `category` | required; you have none, so use one configured value |
| `count` | positive integer |
| `amount` | unit price in rials |
| `commissionType` | `100` when categories are not diverse `[S1, SINGLE-SOURCE]` |
| `totalAmount`, `shippingAmount`, `taxAmount`, `isShipmentIncluded`, `isTaxIncluded` | prices already final: `0`, `0`, `true`, `true` |

**Worked example (two items, 5% surcharge).**

| Line | Calculation | Rials |
|---|---|---|
| Item A | 2 × 1,500,000 | 3,000,000 |
| Item B | 1 × 700,000 | 700,000 |
| Cart total | | 3,700,000 |
| 5% surcharge | 185,000, total would be 3,885,000 | **forbidden** `[S2]` |

The adapter must not send 3,885,000 in any field (not as shipping, tax or an extra item). It returns a configuration error for a SnappPay surcharge. The compliant request is section 4.3 with `amount` 3,700,000.
A 5% discount would be `discountAmount: 185000`, `amount: 3515000`, `totalAmount: 3700000`. A discount given only to SnappPay buyers also breaks "same price as cash"; ask SnappPay first.

---

### 10. After payment

- **Full refund:** cancel. **Partial refund:** update with the new total and remaining items. **Full refund after partials:** cancel.
- SnappPay adjusts the customer's instalments; do not return money to the customer yourself `[S13, SINGLE-SOURCE]`.
- The document asks for an administrator's confirmation before cancel and update because they are irreversible `[S1, SINGLE-SOURCE]`.
- **Trap:** some public libraries refund with `revert` (S7, S10). The document says revert is impossible after settle. Use cancel or update.
- **Delivery report:** none `[S1, NOT DOCUMENTED]`.
- **Performance limits** `[S2, SINGLE-SOURCE]`: cancellation rate 0.5% of finalised orders (customer-requested cancels count; failed orders and partial edits do not), order-update rate 0.25%, and a 0.5% “call per order” threshold (its exact meaning was not established). Exceeding them can restrict the shop.
- The merchant rules also state minimum monthly sales of 100 orders and 500 million toman `[S2, SINGLE-SOURCE]`; confirm whether this is a condition of joining or of keeping the contract.

---

### 11. Adapter recommendations

**Store at creation:** `paymentToken`, `transactionId`, `amountIRR`, `createdAt`, item-id mapping (or derive it by hash), environment/base URL.
**Store later:** current amount after each update; if possible `returnOkSeen` and `verifyUnanswered`.

```ts
const transactionId = (attemptId: string) =>
  "T" + attemptId.replace(/-/g, "").padStart(10, "0");   // ≥ 11 chars with a letter

type Source = "return-ok" | "return-failed" | "job";

async function confirm(a: Attempt, source: Source): Promise<Result> {
  // caller holds the per-attempt lock
  const read = async () => {                  // null = error, unreadable or wrong payment
    const s = await status(a);
    return s && s.transactionId === a.transactionId ? s : null;
  };
  let st = await read();
  if (!st) return "retryable";

  if (st.status === "PENDING" && source === "return-ok") {
    for (let tries = 0; tries < 2; tries++) {
      const answered = await verify(a);       // false = no response; status decides anyway
      st = await read();
      if (!st) return "retryable";
      if (answered || st.status !== "PENDING") break;  // retry only: no answer + PENDING
    }
    if (st.status === "PENDING") return "retryable";
  }
  if (st.status === "VERIFY") {
    await settle(a);
    st = await read();
    if (!st) return "retryable";
  }
  switch (st.status) {
    case "SETTLE":
      if (st.amount !== a.amountIRR) return "retryable";   // + manual review
      return a.recordedPaid ? "already-verified" : "paid";
    case "VERIFY": return "pending";                       // settle again next run
    case "PENDING":
      if (source === "return-failed") return a.verifyUnanswered ? "retryable" : "failed";
      return Date.now() - a.createdAt > 24 * 3600_000 ? "failed" : "pending";
    case "REVERT": return "failed";
    case "CANCEL": return "cancelled";
    default: return "retryable";
  }
}
```

- `verify()` records `verifyUnanswered` when no response arrives. `return-ok` is used only after the checks of section 5.
- Before any verify, check that the order is still payable and unpaid. If it is not, do not verify: the unverified money returns to the customer.
- If you can persist that an `OK` return arrived, let the job call `confirm(a, "return-ok")` for those attempts: that is the documented retry path.
- `status.amount` is checked only after settle, so an unexpected value before settle cannot block settlement.
- After a partial refund compare against the **current** stored amount.
- Full refund: status → `CANCEL` ⇒ done; `SETTLE` ⇒ cancel → status.
- Partial refund: status → `amount === newTotal` ⇒ done; `amount > newTotal` ⇒ update → status; `amount < newTotal` ⇒ manual. If stage shows that status does not report the new total, accept `successful:true` from update as proof.
- Timeouts: OAuth 10 s, create 15 s, verify 30 s, settle 30 s, status 10 s, cancel/update 30 s.
- Fetch a token per handler run; do not persist it.
- Use a fixed egress IP. Log `errorData` and HTTP status; never log credentials or tokens.
- Sending `User-Agent: SnappPay, {client_id}` mirrors the public plugins (optional) `[S8,S9, UNVERIFIED]`.

---

### 12. Problems for the consumer

1. **Surcharge per method** must be disabled for SnappPay (merchant-rule violation; leads to gateway blocking).
2. **Eligibility result is not a boolean only:** your method list must display SnappPay's dynamic title and description.
3. **Mobile is mandatory** at creation; hide the method for customers without one.
4. **Your attempt ids cannot be sent as they are** (numbers shorter than 5 or longer than 10 digits break the rule).
5. **Callback is a cross-site POST.**
6. **No amount in the verify response:** confirmation costs an extra status call.
7. **IP allow-list** (max 3): serverless or changing egress IPs will not work.
8. **Items need a category**, and integer ids; your items have neither.
9. **Automatic refunds vs. admin confirmation:** SnappPay asks for a human confirmation before cancel/update.
10. **Refund-rate limits and minimum monthly sales** in the merchant rules can affect the shop's standing.
11. **Go-live needs a demo review**; production credentials come after it.
12. **Delivery report** data is discarded for this provider.
13. **Recovery of lost or failed confirmations** needs one stored callback fact (`returnOkSeen`); your job design has creation data only.

---

### 13. Critical facts

Evidence shows verbatim field names, paths and values from the source; quoted sentences are limited to one per source. S-ids refer to section 15.

| Id | Fact | Status | Evidence | Sources |
|---|---|---|---|---|
| F1 | Token: password grant + Basic client auth | CONFIRMED | `grant_type=password`, `scope=online-merchant` | S1, S7, S9 |
| F2 | Token lifetime 3600 s | CONFIRMED | `"expires_in": 3600` | S1, S9 |
| F3 | Calls accepted only from allow-listed IPs | CONFIRMED | `Whitelist`; plugin asks the merchant to register the server IP | S1, S3, S8 |
| F4 | Envelope `successful` / `response` / `errorData` | CONFIRMED | `"successful": false`, `errorData.errorCode` | S1, S7, S8 |
| F5 | Eligibility takes `amount` (IRR) and returns `eligible`, `title_message`, `description` | CONFIRMED | `GET /api/online/offer/v1/eligible` | S1, S7, S9 |
| F6 | Create returns `paymentToken`, `paymentPageUrl` | CONFIRMED | `POST /api/online/payment/v1/token` | S1, S7, S9 |
| F7 | `transactionId`: 5–10 digits, or longer with a letter | SINGLE-SOURCE | §5: `۵ تا ۱۰ رقم` | S1 |
| F8 | `paymentMethodTypeDto` requirement | CONFLICT | v1.7 `true`; v2.1 table omits it | S1, S6, S7, S9 |
| F9 | Callback is POST with `transactionId`, `state` OK/FAILED, `amount` | CONFIRMED | `state` `OK / FAILED` | S1, S9 |
| F10 | No callback signature | NOT DOCUMENTED | looked in S1 §7, S6 "Verify" | S1, S6 |
| F11 | Unverified payment is returned to the customer | SINGLE-SOURCE | «عدم فراخوانی Verify منجر به بازگشت مبلغ کسرشده از حساب کاربر» | S1 |
| F12 | Verify time limit | NOT DOCUMENTED | looked in S1–S6 | S1 |
| F13 | Verify once; after timeout, status then retry if `PENDING` | SINGLE-SOURCE | §11 `PENDING`, `۳۰ ثانیه` | S1 |
| F14 | Verify response carries no amount | SINGLE-SOURCE | documented response has `transactionId` only; one library reads `amount` | S1, S10 |
| F15 | Settle is mandatory after verify | CONFIRMED | `POST /api/online/payment/v1/settle` | S1, S7, S8 |
| F16 | Settle deadline | SINGLE-SOURCE | "call the settle Service by the end of the day" | S6 |
| F17 | What happens to a verified, never-settled payment | NOT DOCUMENTED | looked in S1–S6 | S1 |
| F18 | Status values `PENDING, VERIFY, SETTLE, CANCEL, REVERT` | CONFIRMED | same five tokens | S1, S7 |
| F19 | Status returns `amount` | SINGLE-SOURCE | `"amount": 0` in status sample | S1 |
| F20 | Meaning and unit of `status.amount` | UNVERIFIED | assumed current total, IRR | S12 |
| F21 | Status of a paid-but-unverified payment is `PENDING` | UNVERIFIED | inferred from §11 | S1 |
| F22 | Cancel only after settle, irreversible | CONFIRMED | `POST /api/online/payment/v1/cancel` | S1, S9 |
| F23 | Update carries the new, lower total and full cart | CONFIRMED | `amount` must be lower | S1, S9 |
| F24 | Repeat behaviour of settle, cancel, update | NOT DOCUMENTED | looked in S1, S6 | S1 |
| F25 | Error codes 1000, 1003, 1008, 1011, 1013 | SINGLE-SOURCE | `1008 Transaction is duplicated` | S6 |
| F26 | Further codes (1005–1078) and meaning of 1011 | CONFLICT | `ErrCodeTimeout = 1011` vs v1.7 table | S6, S11 |
| F27 | Amounts in rials; total formula | SINGLE-SOURCE | §6 formula; `IRR` | S1 |
| F28 | Surcharge forbidden; same price as cash | SINGLE-SOURCE | «دریافت هرگونه کارمزد یا مبلغ اضافی از کاربر بابت استفاده از اسنپ‌پی ممنوع است» | S2 |
| F29 | `returnURL` must match the registered address | SINGLE-SOURCE | `Callback URL` mismatch error | S1, S3, S5 |
| F30 | Production base URL | UNVERIFIED | `https://api.snapppay.ir` | S9, S10, S11 |
| F31 | Stage base URL | CONFLICT | two different hosts | S7, S11 |
| F32 | `+98` mobile format | UNVERIFIED | `+98` conversion | S7, S9, S10 |
| F33 | Page lifetime | NOT DOCUMENTED | looked in S1–S6 | S1 |
| F34 | No delivery-report operation | NOT DOCUMENTED | looked in S1 contents, S2 | S1, S2 |
| F35 | Whether a 401 request is never processed | UNVERIFIED | inferred from retry-once code | S8, S9 |

---

### 14. Open items

Ordered by possible harm. `SPP_BASE`, `SPP_AT` (access token), `SPP_PT` (payment token) are yours to set. Run on **stage only**.

```bash
export SPP_AT=$(curl -sS -u "$SPP_CLIENT_ID:$SPP_CLIENT_SECRET" \
  --data-urlencode grant_type=password --data-urlencode scope=online-merchant \
  --data-urlencode "username=$SPP_USERNAME" --data-urlencode "password=$SPP_PASSWORD" \
  "$SPP_BASE/api/online/v1/oauth/token" | jq -r .access_token)
spp_status() { curl -sS -i -H "Authorization: Bearer $SPP_AT" "$SPP_BASE/api/online/payment/v1/status?paymentToken=$SPP_PT"; }
spp_post()   { curl -sS -i -H "Authorization: Bearer $SPP_AT" -H 'Content-Type: application/json' \
  --data "{\"paymentToken\":\"$SPP_PT\"}" "$SPP_BASE/api/online/payment/v1/$1"; }
```

| Facts | Question | Safe default | How to settle it |
|---|---|---|---|
| F12, F11 | How long may verify wait? | verify in the callback request; job soon | pay on stage, block the callback, wait 15 / 30 / 60 min, `spp_status`; support Q1 |
| F21, F20, F19, F14 | What does status say after payment but before verify, what is `amount`, and does verify return one? | never mark paid without `SETTLE` + amount | pay on stage without verifying: `spp_status`; then `spp_post verify`, `spp_status`, `spp_post settle`, `spp_status` |
| F17, F16 | Is a verified, unsettled payment reverted or auto-settled? | settle at once, retry until `SETTLE` | support Q2 |
| F24 | What does a second settle / cancel / update return? | status before every mutating call; one at a time | `spp_post settle` twice; `spp_post cancel` twice |
| F35 | Is a 401 request never processed? | resend once, then status | `SPP_AT=bad; spp_post verify; spp_status` (with a fresh token for status) |
| F20 | Does status show the new total after update? | compare amount; if not reported, trust `successful:true` | create a two-item order, settle, update, `spp_status` |
| F25, F26 | Current error codes? | codes never decide a final result | support Q3 |
| F7 | Maximum length and allowed characters of `transactionId`? | `T` + id without hyphens | create on stage with a 37-character value; support Q4 |
| F29 | Does a per-attempt path pass the callback check? | register the `/payment/callback/` base; test | create on stage with your full URL |
| F28 | Is a SnappPay-only discount allowed? | none | support Q5 |
| F8 | Is `paymentMethodTypeDto` still accepted? | send it | create on stage with and without it |
| F30, F31 | Base URLs | configuration value from portal | portal / activation message |
| F32 | Mobile format | `+989…` | create on stage |
| F13 | May the job call verify for a payment with no known callback? | no | on stage: `spp_post verify` on an unpaid token, then pay the same link; support Q6 |
| F27 | Do the unit and the total formula behave as documented? | integer rials; shipping, tax, discount all `0` | create on stage, settle, compare `spp_status` amount |
| F33 | Payment-page lifetime | 24 h before `failed` | support Q7 |
| F10, F34 | Signature? Delivery API? | none; verify server-to-server | support Q8 |

Support questions (send to merchant-support@snapppay.ir):
1. پس از پرداخت کاربر، تا چند دقیقه برای فراخوانی verify فرصت داریم؟
2. اگر تراکنش verify شود ولی settle نشود، برگشت می‌خورد یا خودکار تسویه می‌شود؟ در چه زمانی؟
3. فهرست به‌روز errorCodeهای نسخه 2.1 و معنی هر کدام (به‌ویژه 1011 و 1053) چیست؟
4. حداکثر طول و کاراکترهای مجاز transactionId چیست؟
5. آیا تخفیف فقط برای پرداخت با اسنپ‌پی مجاز است؟
6. اگر callback دریافت نشود و status برابر PENDING باشد، مجازیم verify را فراخوانی کنیم؟
7. paymentToken و صفحه پرداخت تا چه مدت معتبر است؟
8. آیا callback امضا دارد و آیا وب‌سرویس اعلام تحویل وجود دارد؟

---

### 15. Sources

All accessed 2026-12-31. Grade A = SnappPay's own document; C = third-party code.

| Id | URL | Title | Publisher | Version / commit, date | Grade |
|---|---|---|---|---|---|
| S1 | https://academy.snapppay.ir/self-cms/ | مستندات API فروش اقساطی | SnappPay | ویرایش 2.1, updated ۱۹ دی ۱۴۰۴ | A |
| S2 | https://academy.snapppay.ir/merchant-rules/ | قوانین و مقررات فعالیت در اسنپ‌پی | SnappPay | 1.0, ۲۱ آذر ۱۴۰۵ | A |
| S3 | https://academy.snapppay.ir/2026/04/21/activation/ | Activation guide | SnappPay | 2026-04-21 | A |
| S4 | https://academy.snapppay.ir/2026/06/06/snapppay-gateway-tech-guide/ | Technical credentials guide | SnappPay | 2026-06-06 | A |
| S5 | https://academy.snapppay.ir/2026/04/20/faq/ | سوالات متداول اسنپ‌پی | SnappPay | 2026-04-20 | A |
| S6 | https://github.com/backendprogramer/laravel-snapp-pay/tree/main/resources/documents | SnappPay Rest API document: Installment service (EN/FA PDF) | SnappPay, mirrored by a third party | 1.7, 2022-09-20; repo 633fd78 | A (mirror, outdated) |
| S7 | https://github.com/shetabit/multipay | `src/Drivers/SnappPay` | shetabit | 059df38, 2026-12-27 | C |
| S8 | https://github.com/hoomanjamshidi/EDD-Snapppay | EDD gateway plugin | H. Jamshidi | 110a906, 2026-11-17 | C |
| S9 | https://github.com/hadializadeh/SnappPayTester | Flow inspector, modelled on the WooCommerce plugin | H. Alizadeh | 7ba149f, 2026-12-12 | C |
| S10 | https://github.com/amiranmanesh/payvand | `gateway/snapppay` | amiranmanesh | 621c989, 2026-11-05 | C |
| S11 | https://github.com/dargasht/snappay-go | Go client | dargasht | 512ddf3, 2026-12-17 | C |
| S12 | https://github.com/mehrabiyan/snapppay | WHMCS module (written from S1, not run live) | mehrabiyan | 0f8390b, 2026-10-05 | C |
| S13 | https://academy.snapppay.ir/2026/12/21/social-network-order-cancellation/ | Cancellation guide (payment-link sellers) | SnappPay | 2026-12-21 | A |

**Not opened:** the official WooCommerce, PrestaShop and SearchWise plugin packages linked from S3 (download not possible from the research environment), the Postman collection mentioned in S1 (not linked), and anything inside the merchant portal.

---

## پیوست C: TorobPay (مشخصات کامل)

**Scope and reading choices.** Product researched: TorobPay online credit / instalment purchase (CPG) on the merchant's own site. TorobPay's WooCommerce plugin is used as evidence of how the provider itself calls the API, not as the product; in-store journeys and payment links are out. The six consumer results apply to payment confirmation; for refunds `cancelled` = refund completed; for the delivery report `paid` = accepted. "Paid" is read as status `SETTLE` with a matching amount. The official document is a Persian PDF read page by page as rendered images; Persian quotes are transcribed from those images.

**Legend.** `[S1, CONFIRMED]` = source id (section 15) and status. CONFIRMED = an official source (S1, S2) plus one agreeing third-party code base (S3 or S4). Libraries written from the document or never run (S5, S7) and ports (S6) do not confirm anything. SINGLE-SOURCE = one official source. CONFLICT and NOT DOCUMENTED as named. CONSTRUCTED = example built by the researcher. No TorobPay API was called and no credential was used.

---

### 1. Verdict

**READY WITH LIMITS — with one go-live blocker (B1).** Access: **PUBLIC** (document v1.3.31 is open; live use needs a merchant contract and issued credentials).

- **B1:** TorobPay documents six customer fields and an item category as required. Your payment data has none. TorobPay's own plugin can send empty strings, so empty values are probably accepted, but nothing proves it. Run test T1 (section 14) before you build on it.
- Buildable: token, eligibility, create, redirect, callback, verify, settle, status, cancel, update.
- Strong point: status needs only `paymentToken`, and the background job can recover a lost callback.
- **Refuse a surcharge** for this method.
- Document and provider plugin disagree on the OAuth body and on `paymentMethodTypeDto`.
- Not documented: test environment, repeat behaviour, a second refund operation after a partial one.

---

### 2. Flow

| # | Step | Who | Deadline |
|---|---|---|---|
| 1 | OAuth token `POST /api/online/v1/oauth/token` | server | token valid 1 hour `[S1, SINGLE-SOURCE]` |
| 2 | Eligibility `GET /api/online/offer/v1/eligible?amount=` while listing methods | server | your 5 s |
| 3 | Create `POST /api/online/payment/v1/token`; store `paymentToken`, `transactionId`, amount, time | server | order starts as `NEW` |
| 4 | Redirect the browser (GET) to `paymentPageUrl` | browser | 15 min to enter the payment page, else `FAILED` `[S1, SINGLE-SOURCE]` |
| 5 | Customer signs in with mobile OTP and pays the first instalment | customer | after the pay button (`IPG`): 10 min, else `FAILED` |
| 6 | Browser returns to `returnURL` with a **POST** | browser | if the return breaks, the order becomes `W_FOR_VERIFY` by itself within 10 min |
| 7 | `POST …/verify` | server | within at most 10 min in `W_FOR_VERIFY`, else `FAILED` and the money is returned `[S1, SINGLE-SOURCE]` |
| 8 | `POST …/settle` | server | at once. The document says both "until end of day" and "automatic after 10 min" `[S1, CONFLICT]` |
| 9 | `GET …/status` proves `SETTLE` and the amount; record `paid` | server | — |
| 10 | Refunds: `POST …/cancel` (full) or `POST …/update` (partial) | server | 30-day window `[S2, SINGLE-SOURCE]` |

Worst case from creation to a stable result is about 45 minutes (15 + 10 + 10 + 10). This is a sum of the limits above, not a documented figure.

---

### 3. Environments and credentials

| Environment | Base URL | Status |
|---|---|---|
| Production | `https://cpg.torobpay.com` | `[S1, CONFIRMED]` |
| Test / sandbox | none documented | `[NOT DOCUMENTED]`. The provider plugin lets the base URL be changed, so TorobPay support may give one |

| Credential | Use | Secret |
|---|---|---|
| `client_id` | Basic header user | no |
| `client_secret` | Basic header password | **yes** |
| `username` | token request body | no |
| `password` | token request body | **yes** |

All four come from TorobPay under the merchant contract; the merchant panel is `https://panel.torobpay.com/s` `[S2, SINGLE-SOURCE]`.

**Test values.** None published.

**Merchant setup.** An active contract (without one, eligibility returns code 1100) `[S2, SINGLE-SOURCE]`. IP allow-list and callback-URL registration: `[NOT DOCUMENTED]`.

---

### 4. Operations

**Envelope** (not on OAuth) `[S1, CONFIRMED]`:
success `{"successful":true,"response":{…}}`.
Failure (HTTP 4xx/5xx), document: `{"error":{"code":400,"message":"…","data":null,"user_message":"…"},"successful":false}`.
The provider plugin also reads `errorData.errorCode` / `errorData.message` `[S1 vs S2, CONFLICT]`. **Read both shapes.** `code` is a logical code, not the HTTP status.
Success = HTTP 2xx **and** `successful === true` **and** `response` is an object.

All examples are **CONSTRUCTED**; values are invented.

#### 4.1 Token

`POST https://cpg.torobpay.com/api/online/v1/oauth/token`
`Authorization: Basic base64(client_id:client_secret)`

| Variant | Content-Type | Body | Source |
|---|---|---|---|
| **A (use this)** | `application/x-www-form-urlencoded` | `grant_type=password&scope=online-merchant&username=…&password=…` | provider plugin and two libraries `[S2,S3,S4]` |
| B | `application/json` | `{"username":"…","password":"…"}` | document `[S1]` |

Status `[CONFLICT]`. A is what the provider's current code sends.

Response (no envelope): `access_token`; the plugin also reads `expires_in` and falls back to 3300 s.

```
200 {"access_token":"eyJhbGciOiJ..."}
403 {"error":{"code":1011,"message":"invalid Basic header Format","data":null,"user_message":""},"successful":false}
```

**Repeat:** safe. **Cache:** up to 55 min. **On 401 elsewhere:** drop the token, fetch a new one, resend once (the plugin does this). **Timeout:** 10 s (choice).

#### 4.2 Eligibility

`GET https://cpg.torobpay.com/api/online/offer/v1/eligible?amount={IRR}` with `Authorization: Bearer …`

| Query | Required | Value |
|---|---|---|
| `amount` | yes | integer rials |
| `phone_number` | no | sent by the plugin only; not documented |

Response: `eligible` (boolean), `title_message`, `description` `[S1, CONFIRMED]`. The plugin also reads `description_type`.

```
200 {"successful":true,"response":{"eligible":true,"title_message":"پرداخت قسطی با ترب‌پی","description":"۴ قسط"}}
400 {"successful":false,"error":{"code":1011,"message":"Invalid amount","data":null,"user_message":""}}
```

Show the method only on HTTP 200 with `eligible: true`. **Repeat:** safe. **Timeout:** 5 s total including a cold token (the plugin's value). Cache the token so that normally only this call runs.

#### 4.3 Create payment

`POST https://cpg.torobpay.com/api/online/payment/v1/token`, JSON, Bearer.

| Field | Type | Document | What you send |
|---|---|---|---|
| `amount` | int (IRR) | required | final order amount |
| `paymentMethodTypeDto` | string | required, `ONLINE_CREDIT` | `INSTALLMENT` (configurable), see note |
| `returnURL` | string | required | your callback URL |
| `transactionId` | string | required, unique | attempt id |
| `cartList` | array | required, **exactly one cart** | section 9 |
| `address`, `postalCode`, `customer_full_name`, `city`, `province` | string | **required** | `""` (blocker B1) |
| `registration_phone_number` | string | **required** (mobile the customer registered with at your shop) | the mobile if known, else `""` |
| `mobile` | string | optional | `+989xxxxxxxxx` if known `[S2, SINGLE-SOURCE]` |
| `discountAmount` | int | optional | `0` (section 9) |
| `externalSourceAmount` | int | optional | `0` |

**`paymentMethodTypeDto` note** `[CONFLICT]`: the document and libraries S3, S4, S5 send `ONLINE_CREDIT`; the provider plugin v4.9.4 sends `INSTALLMENT` (so do S6, S7). The plugin's value is the one certainly in production use, so default to it and keep it in configuration. A wrong value can only make creation fail; no money moves.

Response: `paymentToken`, `paymentPageUrl` `[S1, CONFIRMED]`. The plugin also **requires** `response.amount` to equal the amount sent and stops checkout otherwise `[S2, SINGLE-SOURCE]`. Compare it when present.

Accept `paymentPageUrl` only if its host is `torobpay.com` or ends in `.torobpay.com` (plugin rule).

```
POST body
{"amount":3700000,"paymentMethodTypeDto":"INSTALLMENT",
 "returnURL":"https://merchant.example/payment/callback/0f3c9a1e-7b2d-4c55-9a61-2f4b8d0e6c11",
 "transactionId":"0f3c9a1e-7b2d-4c55-9a61-2f4b8d0e6c11",
 "discountAmount":0,"externalSourceAmount":0,"mobile":"+989120000000",
 "address":"","postalCode":"","customer_full_name":"","city":"","province":"",
 "registration_phone_number":"+989120000000",
 "cartList":[{"cartId":"0f3c9a1e-7b2d-4c55-9a61-2f4b8d0e6c11","totalAmount":3700000,
   "isShipmentIncluded":true,"isTaxIncluded":true,"shippingAmount":0,"taxAmount":0,
   "cartItems":[{"id":"101","name":"کالای A","category":"general","count":2,"amount":1500000},
                {"id":"102","name":"کالای B","category":"general","count":1,"amount":700000}]}]}

200 {"successful":true,"response":{"paymentToken":"abc123xyz","paymentPageUrl":"https://payment.torobpay.com/p?payment_token=abc123xyz"}}
400 {"successful":false,"error":{"code":1003,"message":"invalid input","data":null,"user_message":""}}
```

**Repeat:** behaviour with a repeated `transactionId` is `[NOT DOCUMENTED]`; after a lost response use a new attempt. A lost response is harmless: the customer never gets the page. **Maximum length of `transactionId`:** not documented. **Timeout:** 15 s (choice).

#### 4.4 Verify

`POST …/api/online/payment/v1/verify`, body `{"paymentToken":"…"}`. Moves `W_FOR_VERIFY` → `W_FOR_SETTLE`. Response: `transactionId` only; no amount is documented `[S1, SINGLE-SOURCE]`.

```
200 {"successful":true,"response":{"transactionId":"0f3c9a1e-7b2d-4c55-9a61-2f4b8d0e6c11"}}
400 {"successful":false,"error":{"code":1053,"message":"invalid order state","data":null,"user_message":""}}
```

**Repeat:** not documented. Never trust the answer alone; read status. **Timeout:** 30 s (choice), then status.

#### 4.5 Settle

`POST …/api/online/payment/v1/settle`, body `{"paymentToken":"…"}`. Moves `W_FOR_SETTLE` → `ONGOING`. Response: `transactionId`.

```
200 {"successful":true,"response":{"transactionId":"0f3c9a1e-7b2d-4c55-9a61-2f4b8d0e6c11"}}
400 {"successful":false,"error":{"code":1053,"message":"invalid order state: SETTLE","data":null,"user_message":""}}
```

The document says that a verified, paid order that is not settled within 10 minutes becomes `ONGOING` by itself and must be shipped (p.21), and elsewhere that settle is mandatory until the end of the same day (p.11) `[S1, CONFLICT]`. Call it at once. **A successful verify therefore commits you to the sale.** The plugin treats error 1053 followed by status `SETTLE` as success. **Timeout:** 30 s (choice).

#### 4.6 Status

`GET …/api/online/payment/v1/status?paymentToken={token}`
Response: `status`, `amount` (total order amount), `transactionId` `[S1]`.

| `status` | Document order states `[S1, CONFIRMED]` | Meaning |
|---|---|---|
| `PENDING` | `NEW`, `IPG`, `W_FOR_VERIFY` | not paid yet, **or paid and waiting for verify** |
| `VERIFY` | `W_FOR_SETTLE` | verified, waiting for settle |
| `SETTLE` | `ONGOING`, `PAID`, `UPDATED` | finalised |
| `REVERT` | `FAILED`, `CANCELED` | failed or cancelled |

```
200 {"successful":true,"response":{"status":"SETTLE","amount":3700000,"transactionId":"0f3c9a1e-7b2d-4c55-9a61-2f4b8d0e6c11"}}
404 {"successful":false,"error":{"code":1007,"message":"no order","data":null,"user_message":""}}
```

**Repeat:** safe. **Timeout:** 10 s (choice).

#### 4.7 Revert (not needed)

`POST …/api/online/payment/v1/revert`, body `{"paymentToken":"…"}`. Only before settle-side states (`W_FOR_VERIFY`); with a successful payment only within 30 minutes of it (code 1065 afterwards) `[S1, SINGLE-SOURCE]`. An unverified payment returns by itself, and cancel covers later states. The provider plugin does not call revert. Success and error shapes are as in 4.4.

```
200 {"successful":true,"response":{"transactionId":"…"}}
400 {"successful":false,"error":{"code":1065,"message":"too late for revert","data":null,"user_message":""}}
```

#### 4.8 Cancel (full refund)

`POST …/api/online/payment/v1/cancel`, body `{"paymentToken":"…"}`; response `transactionId`.
Allowed in `W_FOR_VERIFY`, `W_FOR_SETTLE`, `ONGOING`. Within 30 minutes of payment the money goes back through the gateway; later, paid instalments are returned by bank transfer (Paya). Status becomes `REVERT` `[S1, SINGLE-SOURCE]`.

```
200 {"successful":true,"response":{"transactionId":"0f3c9a1e-7b2d-4c55-9a61-2f4b8d0e6c11"}}
400 {"successful":false,"error":{"code":1053,"message":"invalid order state","data":null,"user_message":""}}
```

**Repeat:** not documented. Read status first; `REVERT` = already done. **Timeout:** 30 s (choice).

#### 4.9 Update (partial refund)

`POST …/api/online/payment/v1/update`

| Field | Required | Notes |
|---|---|---|
| `paymentToken` | yes | |
| `amount` | yes | **new total**, lower than the current one |
| `cartList` | yes | full remaining cart |
| `paymentMethodTypeDto` | yes | same value as at creation |
| `discountAmount`, `externalSourceAmount` | no | default 0 |
| six customer fields | **no** | optional here |

Only `ONGOING` orders; orders with a discount code cannot be edited (code 1016) `[S1, SINGLE-SOURCE]`. Response: `transactionId`.

```
200 {"successful":true,"response":{"transactionId":"0f3c9a1e-7b2d-4c55-9a61-2f4b8d0e6c11"}}
400 {"successful":false,"error":{"code":1016,"message":"orders with discounts cannot be updated","data":null,"user_message":""}}
```

**Repeat:** not documented. The amount is absolute, so a repeat cannot subtract twice. **After an update:** the mapping in 4.6 has a separate `UPDATED` state, while update and cancel are both documented for `ONGOING` (cancel also for the two waiting states). Whether a second update, or a cancel, is accepted afterwards is `[NOT DOCUMENTED]`. **Timeout:** 30 s (choice).

The plugin also calls `GET …/payment/v1/list`, which the document does not describe. Do not use it.

---

### 5. Callback

| Item | Value |
|---|---|
| Method | **POST**, `application/x-www-form-urlencoded`, to `returnURL` `[S1, CONFIRMED]` |
| `transactionId` | the value you sent |
| `state` | `OK` or `FAILED` |
| `amount` | rials |
| Signature | none documented |

Rules:
1. Treat the body as untrusted. Load the attempt by `attemptId` from the path and require posted `transactionId` = stored value; otherwise change nothing.
2. Use only your stored `paymentToken` and amount.
3. `state=OK` → per-attempt lock → `confirm(a, "return-ok")` (section 11).
4. Any other `state` → no verify; read status only. The document says a failed payment moves the order to `FAILED`, so status normally shows `REVERT`.
5. The POST is cross-site: `SameSite=Lax` cookies are not sent. Exempt the route from CSRF checks, do not rely on the session, answer `303` to your result page.
6. A query string in `returnURL` is accepted in practice: the provider plugin adds one `[S2, SINGLE-SOURCE]`.

---

### 6. Code map

A code never produces a final payment result; **status does**. Codes are not unique across endpoints.

**OAuth** `[S1]`: 1000/403 invalid Basic header · 1011/403 invalid Basic header Format · 1017/404 invalid Basic header, No merchant · 1099/403 merchant inactive · 1023/403 no username or password · 1024 (plugin only: wrong user name or password). All → `retryable` + configuration alert, for every operation.

**Eligibility** `[S1]`: 1000/401 Merchant is not authenticated (new token once) · 1099/403 merchant inactive · 1000/400 no amount found · 1011/400 Invalid amount · 1100 no active contract (`[S2]`). All → method not offered.

**Create** `[S1]`:

| Code (HTTP) | Original message | Result |
|---|---|---|
| 1000 (401) | Merchant is not authenticated | new token, resend once; then `retryable` |
| 1099 (403) | merchant inactive | `failed` + alert |
| 1003 (400) | invalid input | `failed` + alert (first suspect: blocker B1, then `paymentMethodTypeDto`) |
| 1011 (400) | can't create order | `retryable` (new attempt) |

**Order operations**

| Code (HTTP) | Original message / meaning | Verify, settle | Status | Cancel, update |
|---|---|---|---|---|
| 1000 (401) | not authenticated | new token, resend once | same | same |
| 1000 (400) | no amount found (status: `paymentToken` missing) | — | `retryable` + bug alert | — |
| 1099 (403) | merchant inactive | `retryable` + alert | same | same |
| 1005 (400) | invalid token (payment token) | read status | `retryable` + manual | `retryable` + manual |
| 1007 (404) | no order | read status | `retryable` + manual | `retryable` + manual |
| 1048 (400) | not matching token and order / other merchant | read status | `retryable` + manual | `retryable` + manual |
| 1053 (400) | invalid order state | read status | — | read status |
| 1065 (400) | too late for revert | — | — | (revert only) use cancel |
| 1012, 1014 `[S2]` | new amount not lower | — | — | read status; not applied → `failed` |
| 1013 `[S2]` | new amount must be above zero | — | — | `failed` (use cancel) |
| 1016 (400) | orders with discounts cannot be updated | — | — | update: `failed` + manual |
| 1054 `[S2]` | 30-day edit/cancel window expired | — | — | `failed` + manual |

**Transport and unknowns**

| Condition | Create | Verify / settle | Status | Cancel / update |
|---|---|---|---|---|
| Unknown code or `successful:false` | `retryable` (new attempt) | read status | `retryable` | read status |
| HTTP 5xx | `retryable` (new attempt) | read status | `retryable` | read status |
| Timeout / reset | `retryable` (new attempt) | read status | `retryable` | read status |
| Unreadable body | `retryable` (new attempt) | read status | `retryable` | read status |
| Token call fails | `retryable` | `retryable` | `retryable` | `retryable` |

**Status → result** (only after `transactionId` matches)

| `status` | Confirmation | Full refund | Partial refund |
|---|---|---|---|
| `SETTLE`, amount matches | `paid` / `already-verified` | not done yet | `amount` = new total → `cancelled` |
| `SETTLE`, amount differs | `retryable` + manual | — | higher → update; lower → `retryable` + manual |
| `VERIFY` | settle; until then `pending` | cancel | `retryable` |
| `PENDING` | `pending` (job may verify, section 8) | `retryable` + manual | `retryable` + manual |
| `REVERT` | `failed` | `cancelled` | `retryable` + manual (order is gone) |
| other | `retryable` + alert | `retryable` | `retryable` |

---

### 7. Money

- Unit: **rials**, integers `[S1, CONFIRMED]`. IRT × 10.
- Minimum **200,000 IRR**; above 1,000,000,000 IRR is invalid `[S1, SINGLE-SOURCE]`.
- `amount` = the final order amount; the plugin sends the same number as `cartList[0].totalAmount`, with pre-discount unit prices and `discountAmount` `[S2, SINGLE-SOURCE]`.
- **Proof of amount:** verify returns none. Status returns the order total `[S1]`; that it is in rials is inferred from the create field. Record `paid` only for `SETTLE` with an equal amount.
- **Surcharge:** the provider plugin strips any fee added for TorobPay and says it "Stops other plugins from adding a fee or raising prices" `[S2, SINGLE-SOURCE]`. Refuse a surcharge; confirm with your contract.
- Commission and payout timing: not in the document.

---

### 8. Scenarios

| # | Scenario | Handling | Result |
|---|---|---|---|
| 1 | Success, callback, verify ok | verify → settle → status `SETTLE` + amount | paid |
| 2 | Customer cancels / credit refused | `state=FAILED`; no verify; status `REVERT` (if still `PENDING`: pending, the job closes it) | failed |
| 3 | Paid, callback never arrives | job: status `PENDING` → verify → status. Succeeds only if the order is `W_FOR_VERIFY` | paid, or failed after auto-refund |
| 4 | Verify times out after processing | status `VERIFY` → settle → status | paid |
| 5 | Callback twice / concurrent verifies | per-attempt lock; second run reads status `SETTLE` | already-verified |
| 6 | Forged callback / other payment's ids | `transactionId` must match; only the stored token is used; status decides | no state change |
| 7 | Different or missing amount | callback amount ignored; status amount mismatch never becomes paid | retryable + manual |
| 8 | Verify ok, settle fails | status `VERIFY` → pending; job settles; TorobPay also finalises after 10 min | pending → paid |
| 9 | Job asks while customer is on the page | `PENDING`: verify is refused (expected 1053) and changes nothing | pending |
| 10 | Job asks after deadline | unpaid or unverified orders are `REVERT`; verified ones are `SETTLE` | failed / paid |
| 11 | Token expires between calls | 401 → new token, resend once | continues |
| 12 | Surcharge / discount so items do not add up | surcharge: refuse. Discount: put net unit prices in the cart (section 9) | — |
| 13 | Full cancel before settle / after settle / after delivery | cancel in `VERIFY` or `SETTLE`; delivery makes no difference | cancelled |
| 14 | Partial, second partial, full | update(total 1) → update(total 2) → cancel. The second update and the cancel after an update may be refused (not documented) | cancelled / retryable |
| 15 | Cancel / update times out, runs again | status first: `REVERT`, or amount = target → done | cancelled |
| 16 | Refund still unconfirmed after 15 min | no "refund pending" state exists; alert and finish in the merchant panel | retryable + manual |
| 17 | Delivery report missing / late / twice | no API: accept and do nothing | paid |

**About scenario 3 and 9.** Verify from the job rests on two things: the document says an order left in `W_FOR_VERIFY` is refunded after at most 10 minutes, and the provider plugin itself calls verify on `PENDING` orders before cancelling them `[S2, SINGLE-SOURCE]`. That a refused verify on `NEW`/`IPG` leaves the order untouched is assumed, not documented. Conditions:
- Run the job **every 2–3 minutes** for the first 45 minutes; a slower job misses the window.
- **Never verify if the order is already paid (by any attempt or method) or is no longer payable**, otherwise the customer gets an unwanted loan.

---

### 9. Credit and cart

**Eligibility.** Amount only; no items, no national code. Show `title_message` and `description`. Hide the method on `eligible:false`, error or timeout.

**Customer data (blocker B1).** See section 12.

**Plans.** The screens in the document show four monthly instalments, the first paid at checkout. No plan parameter exists.

**Cart rules** `[S1]`:

| Field | Rule |
|---|---|
| `cartList` | exactly one cart |
| `cartId` | string (the plugin sends an integer) |
| `totalAmount` | required, rials |
| `shippingAmount`, `taxAmount`, `isShipmentIncluded`, `isTaxIncluded` | optional; your prices are final: `0`, `0`, `true`, `true` |
| `cartItems[].id`, `name` | required strings |
| `count`, `amount` | required; `amount` is the unit price in rials (the plugin sends unit price) |
| `category` | required; you have none, so use one configured value (S4 uses a default too) |
| `commissionType` | optional; only `0` is allowed; omit |

**Worked example (two items, 5% surcharge).**

| Line | Calculation | Rials |
|---|---|---|
| Item A | 2 × 1,500,000 | 3,000,000 |
| Item B | 1 × 700,000 | 700,000 |
| Total | | 3,700,000 |
| 5% surcharge | 185,000 | **refuse**; do not send it as tax, shipping or an extra item |

The compliant request is the example in 4.3. For a 5% **discount**, send net unit prices (A 1,425,000; B 665,000), `totalAmount` = `amount` = 3,515,000 and `discountAmount` 0. This is a design choice: it keeps update usable if TorobPay refuses updates for discounted orders (code 1016). When a discount does not divide evenly over quantities, split one line.

---

### 10. After payment

- **Full refund:** cancel. **Partial refund:** update with the new total and remaining items. **Full refund after partials:** cancel (acceptance after an update is not documented; if refused, finish in the merchant panel).
- TorobPay handles the customer's money and instalments; do not pay the customer yourself.
- Cancel and update stop working 30 days after the order `[S2, SINGLE-SOURCE]`.
- **Delivery report:** none `[NOT DOCUMENTED]`.

---

### 11. Adapter recommendations

**Store at creation:** `paymentToken`, `transactionId`, `amountIRR`, `createdAt`, base URL.
**Store later:** current amount after each update.

```ts
type Result = "paid" | "already-verified" | "pending" | "failed" | "cancelled" | "retryable";
type Source = "return-ok" | "return-failed" | "job";
type Attempt = {
  paymentToken: string; transactionId: string; amountIRR: number;
  recordedPaid: boolean;
  orderPaidByOtherAttempt: boolean;   // also true if paid by another method or no longer payable
};
type Status = { status: string; amount: number; transactionId: string };
type Api = {
  status(token: string): Promise<Status | null>;      // null = error or unreadable
  verify(token: string): Promise<void>;               // never throws; status decides
  settle(token: string): Promise<void>;
  cancel(token: string): Promise<void>;
  update(token: string, total: number): Promise<{ ok: boolean; code?: number }>;
};

async function read(api: Api, a: Attempt): Promise<Status | null> {
  const s = await api.status(a.paymentToken);
  return s && s.transactionId === a.transactionId ? s : null;
}

// The caller holds a per-attempt lock.
async function confirm(api: Api, a: Attempt, source: Source): Promise<Result> {
  let st = await read(api, a);
  if (!st) return "retryable";
  if (st.status === "PENDING" && source !== "return-failed" && !a.orderPaidByOtherAttempt) {
    await api.verify(a.paymentToken);
    st = await read(api, a);
    if (!st) return "retryable";
  }
  if (st.status === "VERIFY") {
    await api.settle(a.paymentToken);
    st = await read(api, a);
    if (!st) return "retryable";
  }
  switch (st.status) {
    case "SETTLE":
      if (st.amount !== a.amountIRR) return "retryable";          // + manual review
      return a.recordedPaid ? "already-verified" : "paid";
    case "VERIFY":
    case "PENDING": return "pending";
    case "REVERT": return "failed";
    default: return "retryable";
  }
}

async function fullRefund(api: Api, a: Attempt): Promise<Result> {
  const st = await read(api, a);
  if (!st) return "retryable";
  if (st.status === "REVERT") return "cancelled";
  if (st.status !== "SETTLE" && st.status !== "VERIFY") return "retryable";
  await api.cancel(a.paymentToken);
  const after = await read(api, a);
  return after?.status === "REVERT" ? "cancelled" : "retryable";
}

async function partialRefund(api: Api, a: Attempt, newTotal: number): Promise<Result> {
  const st = await read(api, a);
  if (!st || st.status !== "SETTLE") return "retryable";
  if (st.amount === newTotal) return "cancelled";
  if (st.amount < newTotal) return "retryable";                   // + manual review
  const res = await api.update(a.paymentToken, newTotal);
  if (res.ok) return "cancelled";
  return res.code === 1016 || res.code === 1054 ? "failed" : "retryable";
}
```

- `newTotal` must be above zero; use `fullRefund` for zero.
- If a test shows that status does not report the new total after update, store the total after `successful:true` and compare with your own record.
- Alert if a payment is still `PENDING` two hours after creation.
- Timeouts: OAuth 10 s, eligibility 5 s, create 15 s, verify/settle/cancel/update 30 s, status 10 s.
- Cache the bearer token in memory for up to 55 minutes.
- Keep `paymentMethodTypeDto`, the category value and the base URL in configuration.
- Never log credentials or tokens.

---

### 12. Problems for the consumer

#### B1. Required customer data that you do not have (blocker)

**Requirement** `[S1]` (create, p.13–15, each marked required):

| Field | Document description |
|---|---|
| `address` | «آدرس وارد شده توسط کاربر در صفحه checkout» |
| `postalCode` | «کدپستی وارد شده توسط کاربر در صفحه checkout» |
| `customer_full_name` | «نام و نام خانوادگی مشتری» |
| `city`, `province` | chosen by the customer at checkout |
| `registration_phone_number` | mobile the customer used to register at your shop |
| `cartItems[].category` | product or service category |

Your side: order items carry only id, title, quantity and unit price, and the payment data holds no address or name.

**Evidence that empty or missing values are accepted**
- Provider plugin v4.9.4 sends `""` for `registration_phone_number` when the shop has no phone-registration plugin, and `""` for `address`, `postalCode`, name, city or province when the order lacks them; `category` can be `null` `[S2]`.
- S4, S6 and S7 send none of the six fields; S3 sends them only when supplied.
- The update call documents the same six fields as optional `[S1]`.

**Evidence that they may be validated**
- The document marks all of them required.
- The plugin's text for create error 1003 tells the merchant to check the address, postal code and mobile number `[S2]`.
- No source shows a successful live payment without them. S7 states that it was never paid live.

**Status: CONFLICT, unproven.**

**What can go wrong.** Creation fails with 400/1003: the customer cannot pay with TorobPay, and no money moves. A less visible risk: creation succeeds but TorobPay's credit or risk checks reject such orders later, or the demo/contract review requires real data. Nothing documents either.

**Options**

| Option | Advantage | Cost / risk |
|---|---|---|
| A. Extend the consumer interface with an optional `customer` object (name, address, postal code, city, province, registered mobile) and a `category` per item | follows the document; future-proof; other providers can use it | change in your core types and checkout; you must collect the data |
| B. Send `""` and a fixed category | no change to your design; what the provider's plugin effectively does for missing data | depends on undocumented tolerance; can break without notice |
| C. Do not offer TorobPay until support answers and test T1 passes | no risk | delays the method |

**Recommendation:** A as optional fields that default to `""`, plus test T1 before go-live. It works today under B's assumption and needs no redesign if TorobPay enforces the fields. Never send invented names or addresses.

#### Other problems

2. **Surcharge per method** must be refused.
3. **Job frequency:** recovering a lost callback needs runs every 2–3 minutes.
4. **One order, several attempts:** the job must not verify when the order is already paid.
5. **Discounts** may block partial refunds (code 1016).
6. **A second partial refund, or a full refund after a partial one,** may be refused.
7. **30-day limit** on refunds.
8. **No test environment** is documented; the first test is on production.
9. **Callback is a cross-site POST.**
10. **Delivery report** data is discarded.
11. **Eligibility** returns text your method list must display.

---

### 13. Critical facts

Quotes are verbatim; Persian quotes are transcribed from page images.

| Id | Fact | Status | Evidence | Sources |
|---|---|---|---|---|
| F1 | Production base URL | CONFIRMED | `https://cpg.torobpay.com` | S1, S3 |
| F2 | Basic client auth plus user name and password | CONFIRMED | `base64(client_id:client_secret)` | S1, S2, S3, S4 |
| F3 | OAuth body encoding | CONFLICT | `application/json` vs `'grant_type' => 'password'` | S1, S2, S3, S4 |
| F4 | Token lifetime 1 hour | SINGLE-SOURCE | «این توکن تا یک ساعت معتبر است.» | S1 |
| F5 | Envelope `successful` / `response` | CONFIRMED | `'successful': false` | S1, S3, S4 |
| F6 | Error object key | CONFLICT | `error` vs `errorData` | S1, S2 |
| F7 | Eligibility returns `eligible`, `title_message`, `description` | CONFIRMED | `api/online/offer/v1/eligible` | S1, S3 |
| F8 | Amount limits | SINGLE-SOURCE | «حداقل مبلغ: 200,000 ریال» | S1 |
| F9 | Create returns `paymentToken`, `paymentPageUrl` | CONFIRMED | `"paymentPageUrl"` | S1, S3, S4 |
| F10 | Create response carries `amount` | SINGLE-SOURCE | `$response['response']['amount']` | S2 |
| F11 | `paymentMethodTypeDto` value | CONFLICT | `ONLINE_CREDIT` vs `'INSTALLMENT'` | S1, S2, S3, S4 |
| F12 | Six customer fields required | CONFLICT | required mark vs plugin sends `''` | S1, S2, S3, S4 |
| F13 | `category` required | CONFLICT | required mark; plugin may send `null` | S1, S2 |
| F14 | Exactly one cart | SINGLE-SOURCE | «تنها یک سبد خرید قابل قبول است» | S1 |
| F15 | Callback POST with `transactionId`, `state`, `amount` | CONFIRMED | `state=OK&amount=10000` | S1, S2, S3 |
| F16 | Unpaid orders expire (15 min / 10 min) | SINGLE-SOURCE | «پس از گذشت ۱۵ دقیقه» | S1 |
| F17 | Unverified paid order refunded after ≤10 min | SINGLE-SOURCE | «هزینه کاربر عودت داده می‌شود» | S1 |
| F18 | Settle deadline | CONFLICT | «تا پایان همان روز الزامی است» vs 10-min auto | S1 |
| F19 | Verify and settle return no amount | SINGLE-SOURCE | `"transactionId": "txn-001"` | S1 |
| F20 | Status values `PENDING`, `VERIFY`, `SETTLE`, `REVERT` | CONFIRMED | `PENDING` = `NEW`, `IPG`, `W_FOR_VERIFY` | S1, S3 |
| F21 | Status `amount` is the order total in rials | SINGLE-SOURCE | «مبلغ کل سفارش» | S1 |
| F22 | Provider code verifies `PENDING` orders to recover them | SINGLE-SOURCE | reconcile "rescue" path | S2 |
| F23 | Revert only before verify and within 30 min | SINGLE-SOURCE | `too late for revert` | S1 |
| F24 | Cancel states and refund channel | SINGLE-SOURCE | `W_FOR_VERIFY, W_FOR_SETTLE, ONGOING` | S1 |
| F25 | Update only `ONGOING`, lower amount | SINGLE-SOURCE | `ONGOING` | S1 |
| F26 | Discounted orders cannot be updated | SINGLE-SOURCE | `orders with discounts cannot be updated` | S1 |
| F27 | 30-day edit/cancel window | SINGLE-SOURCE | "30-day window to edit or cancel" | S2 |
| F28 | Surcharge not allowed | SINGLE-SOURCE | "adding a fee or raising prices on TorobPay" | S2 |
| F29 | Amounts are integer rials | CONFIRMED | «واحد قیمتی ریال می‌باشد.» | S1, S3 |
| F30 | Test environment, IP allow-list, delivery report | NOT DOCUMENTED | 35 pages read | S1 |
| F31 | Repeat behaviour of verify, settle, cancel, update | NOT DOCUMENTED | 35 pages read | S1 |
| F32 | Update or cancel after a first update | NOT DOCUMENTED | `ONGOING, PAID, UPDATED` | S1 |

---

### 14. Open items

Most harmful first. Commands are for **you** to run; none were run.

| # | Facts | Risk | Safe default | How to close |
|---|---|---|---|---|
| 1 | F12, F13 (B1) | method unusable | optional fields, `""` | T1, Q1 |
| 2 | F17, F22 | lost sale; wrong job design | job every 2–3 min, verify `PENDING` | Q2 |
| 3 | F18 | order finalised without your settle | settle at once; treat verify as commitment | Q3 |
| 4 | F32 | second partial, or full refund after partial, stuck | `retryable` + manual | Q4 |
| 5 | F31 | repeated operation | status first | Q5 |
| 6 | F25, F26, F27 | refund impossible | `failed` + manual; net prices | Q4 |
| 7 | F28 | contract breach | refuse surcharge | Q6 |
| 8 | F11 | creation fails | `INSTALLMENT`, configurable | T2 |
| 9 | F3 | login fails | form-urlencoded | T0 |
| 10 | F6 | error codes unreadable | read both shapes | T1 output |
| 11 | F10 | create blocked wrongly | compare only if present | T1 output |
| 12 | F21, F19 | amount unproven | require equality in `SETTLE` | first real payment |
| 13 | F4, F8, F14, F16, F23, F24 | minor | follow the document | — |
| 14 | F30 | no safe testing | small real purchase, cancel within 30 min | Q7 |

**T0 — login** (moves no money):

```bash
BASE=https://cpg.torobpay.com
TOKEN=$(curl -sS -X POST "$BASE/api/online/v1/oauth/token" \
  -u "$TP_CLIENT_ID:$TP_CLIENT_SECRET" \
  --data-urlencode grant_type=password --data-urlencode scope=online-merchant \
  --data-urlencode "username=$TP_USERNAME" --data-urlencode "password=$TP_PASSWORD" \
  | jq -r .access_token)
echo "${TOKEN:0:12}…"
```

**T1 — the blocker.** This creates a real `NEW` order on production. Nothing is charged unless someone pays it, and it expires by itself. Replace the callback host with your own.

```bash
curl -sS -i -X POST "$BASE/api/online/payment/v1/token" \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"amount":2000000,"paymentMethodTypeDto":"INSTALLMENT",
       "returnURL":"https://YOUR-SHOP/payment/callback/probe-1","transactionId":"probe-1",
       "address":"","postalCode":"","customer_full_name":"","city":"","province":"",
       "registration_phone_number":"",
       "cartList":[{"cartId":"probe-1","totalAmount":2000000,
         "cartItems":[{"id":"1","name":"test","category":"general","count":1,"amount":2000000}]}]}'
```

Run it again with a new `transactionId` and the six fields removed. A success here proves that creation accepts them, not that a payment completes; finish one real small purchase and cancel it within 30 minutes if you need proof.

**T2 — plan value.** Repeat T1 with `"paymentMethodTypeDto":"ONLINE_CREDIT"` and a new `transactionId`.

**Support questions (Persian):**

- **Q1.** «در سرویس token، اگر address، postalCode، customer_full_name، city، province، registration_phone_number و category خالی ارسال شوند یا ارسال نشوند، سفارش و اعتبارسنجی بدون مشکل انجام می‌شود؟ سامانه‌ی ما این داده‌ها را هنگام ساخت پرداخت ندارد.»
- **Q2.** «فراخوانی verify روی سفارشی که هنوز NEW یا IPG است فقط خطا می‌دهد و وضعیت سفارش را تغییر نمی‌دهد؟ مهلت دقیق W_FOR_VERIFY چقدر است؟»
- **Q3.** «اگر settle فراخوانی نشود، سفارش بعد از ۱۰ دقیقه خودکار ONGOING می‌شود یا تا پایان روز مهلت داریم؟»
- **Q4.** «آیا سفارشی که یک بار update شده (UPDATED) دوباره قابل update و cancel است؟ سفارشی که discountAmount دارد قابل update است؟»
- **Q5.** «تکرار verify، settle، cancel و update با همان paymentToken چه پاسخی می‌دهد؟»
- **Q6.** «آیا افزودن کارمزد یا تغییر قیمت برای پرداخت با ترب‌پی مجاز است؟»
- **Q7.** «محیط تست (sandbox) و محدودیت IP دارید؟»

---

### 15. Sources

Access date for all: 2026-12-31 (S2 store page read 2026-12-31 from a copy stored 2026-12-24).

| Id | Source | Publisher | Version / commit, date | Grade |
|---|---|---|---|---|
| S1 | https://storage.torobpay.com/backend/cpg_documents/TorobPayCPG.pdf «مستندات درگاه خرید اعتباری(CPG) ترب‌پی» | TorobPay | v1.3.31; cover ۲۱ فروردین ۱۴۰۵ | A |
| S2 | https://wordpress.org/plugins/torobpay-for-woocommerce/ ; code read from mirror https://github.com/WordPressBugBounty/plugins-torobpay-for-woocommerce | TorobPay | plugin 4.9.4; mirror 29b1c0e, 2026-12-20 | B |
| S3 | https://github.com/shetabit/multipay (`src/Drivers/TorobPay/TorobPay.php`) | third party | 059df38, 2026-12-27 | C |
| S4 | https://github.com/amiranmanesh/payvand (`gateway/torobpay/`) | third party | 621c989, 2026-11-05 | C |
| S5 | https://github.com/dargasht/torobpay-go | third party, written from S1 | 7e591e2, 2026-12-15 | C |
| S6 | https://github.com/hadikhanian/laravel-rust-multipay | third party, follows S3 | 911ee30, 2026-12-27 | C |
| S7 | https://github.com/idwnis/saleor-iran-payments (`src/gateways/credit.ts`) | third party, written after S2 (4.9.3), never paid live | 96e5cbf, 2026-12-19 | C |

**Not opened or left out:** the merchant panel; any TorobPay API; the plugin's widget, campaign and in-store code.

---

## پیوست D: SalamPay (مشخصات کامل)

**Scope and reading choices.** Product researched: SalamPay (سلام‌پی, Basalam's credit service) as a payment gateway on the merchant's **own** site. Out: Basalam marketplace seller settings, in-person SalamPay, and the app-store payment API at `developers.basalam.com/docs/payment/*`, which is a different product. No public API documentation was found. The only code that calls the gateway is the WooSalam (`sync-basalam`) WordPress plugin, published under the name "hamsalam" / "Woosalam Dev". Nothing opened in this research proves that Basalam or SalamPay publishes it, so it is graded **C** (third party) and every fact from it is **UNVERIFIED**. If Basalam confirms authorship, those facts become SINGLE-SOURCE.

**Legend.** `[S1, UNVERIFIED]` = source id (section 15) and status. CONFLICT and NOT DOCUMENTED as named. CONSTRUCTED = example built by the researcher. No SalamPay payment API was called and no credential was used.

---

### 1. Verdict

**BLOCKED for production.** Access: **PRIVATE** (the plugin needs a "connection key" from the SalamPay seller panel; no public API document).

- Which status means paid rests on one plugin of unproven authorship. A wrong reading would ship goods without payment or lose a paid order.
- Refunds cannot be retried safely without stored state (section 11).
- What exists is enough to write the adapter behind a disabled feature flag.
- **To unblock:** written confirmation or documentation from SalamPay, or one supervised real purchase that confirms the statuses (section 14, T1–T3).

---

### 2. Flow

| # | Step | Who | Deadline (all `[S1, UNVERIFIED]`) |
|---|---|---|---|
| 1 | Choose a random int32 `reference_id`; store it before any call | server | — |
| 2 | `POST /public-api/v1/sessions`; store session `id`, `key`, `expires_at` | server | 30 s request timeout |
| 3 | Redirect to `https://salampay.basalam.com/payment-interface/{key}` | browser | until `expires_at` (read as Tehran time when it has no zone) |
| 4 | Customer pays on SalamPay | customer | session lifetime |
| 5 | Browser (or SalamPay) calls `callback_url` (GET or POST) | — | — |
| 6 | `GET /public-api/v1/payments/references/{reference_id}`; status value `3` + same amount ⇒ paid | server | plugin re-asks after 60 s, then every 15 min, about 24 h |
| 7 | Refunds: `POST /public-api/v1/refunds`, then poll status | server | asynchronous |

There is **no verify and no settle call** in the plugin.

---

### 3. Environments and credentials

| Environment | Base URL | Status |
|---|---|---|
| Production API | `https://salam-pay-api.basalam.com` | `[S1, UNVERIFIED]` |
| Customer page | `https://salampay.basalam.com/payment-interface/{key}` | `[S1, UNVERIFIED]` |
| Test / sandbox | none. The plugin has only a developer-local override for simulations | `[NOT DOCUMENTED]` |

| Credential | Format | Secret | Where from |
|---|---|---|---|
| Connection key (`client_secret`, «کلید اتصال») | string, sent as header `X-Client-Secret` | **yes** | `https://salampay-seller.basalam.com/` (login required; not entered) `[S1, UNVERIFIED]` |

**Test values.** None.
**Merchant setup.** A SalamPay seller account and key. Who may apply (only Basalam booth owners or any shop), IP allow-list, callback registration, commission: `[NOT DOCUMENTED]`.

---

### 4. Operations

Common headers: `X-Client-Secret`, `Accept: application/json`, `Content-Type: application/json`. **Do not follow redirects** with this header. Errors are non-2xx; a reply counts as SalamPay's own only if the JSON has a non-empty `errors` array or a `detail` field. `errors[].message` carries codes shaped like `v1.x.y` `[S1, UNVERIFIED]`.

All examples are **CONSTRUCTED**; values and error codes are invented. Assumed names beyond those the plugin reads are marked.

#### 4.1 Create session

`POST /public-api/v1/sessions`

| Field | Type | Required by plugin | Notes |
|---|---|---|---|
| `amount` | int (IRR) | yes | more than 1000 |
| `reference_id` | int32 | yes | your number; plugin uses a random value in 1000000000–2147483647 |
| `callback_url` | string | yes | |
| `items[]` | array | yes | `id` (int), `title`, `category:{id,title}`, `unit_price`, `quantity`, `metadata` |
| `discount` | int | yes | Σ(`unit_price`×`quantity`) − `discount` = `amount` |
| `metadata` | object | yes | plugin sends `integration` and a random `salampay_attempt` |
| `mobile` | string | no | `09XXXXXXXXX`; `""` is rejected |

Response: `session:{id, key, amount, reference_id, expires_at}`. Check that `amount` and `reference_id` echo your values.

```
POST body
{"amount":3700000,"reference_id":1530447712,
 "callback_url":"https://merchant.example/payment/callback/0f3c9a1e-7b2d-4c55-9a61-2f4b8d0e6c11",
 "items":[{"id":101,"title":"کالای A","category":{"id":1,"title":"عمومی"},"unit_price":1500000,"quantity":2,"metadata":{"order_item_id":101}},
          {"id":102,"title":"کالای B","category":{"id":1,"title":"عمومی"},"unit_price":700000,"quantity":1,"metadata":{"order_item_id":102}}],
 "discount":0,"mobile":"09120000000","metadata":{"integration":"custom","salampay_attempt":"9f0c2b7e5a1d4c3f8b6a0d2e4c6a8b10"}}

200 {"session":{"id":5531,"key":"k_abc123","amount":3700000,"reference_id":1530447712,"expires_at":"2026-12-31T12:15:00"}}
422 {"errors":[{"message":"v1.session.invalid_amount"}]}
```

**Repeat:** HTTP 409 means the reference belongs to another payment: never ask about it for this order; start a new attempt. After a lost reply do not send the same reference again. The customer has no link, so cannot pay.

#### 4.2 Payment inquiry

`GET /public-api/v1/payments/references/{reference_id}`
No body.

| Response field | Type | Use |
|---|---|---|
| `id` | positive int | payment id |
| `reference_id` | int | must equal yours |
| `amount` | int (IRR) | proof of amount |
| `status` | object `{value or id, name}` or scalar | see below |
| `session_id` | int, optional | must equal yours when present |
| `metadata` or `session.metadata` | object | echoes `salampay_attempt` |

| Status | Plugin's reading `[S1, UNVERIFIED]` |
|---|---|
| value `3` | paid |
| name `FAILED`, `CANCELLED`, `CANCELED`, `EXPIRED` | failed |
| value `3` with a failed name | contradiction, ask again |
| anything else | pending |

```
200 {"id":88123,"reference_id":1530447712,"amount":3700000,"status":{"value":3,"name":"PAID"},"session_id":5531}
404 {"detail":"not found"}
```

(`"PAID"` is an assumed name; only the value `3` is read.) **404 is not failure** while the session may still be open. **Repeat:** safe. **Timeout:** 30 s.

#### 4.3 Session inquiry

`GET /public-api/v1/sessions/{key}`. No body.

| Response field (under `session`, or top level) | Use |
|---|---|
| `id`, `key`, `reference_id`, `amount` | must equal the stored values |
| `expires_at` | ISO time; no zone = Tehran |
| `status` | `EXPIRED`, `TIMED_OUT`, `TIMEOUT` = expired; `PAID`, `SUCCEEDED`, `SUCCESS`, `COMPLETED`, `SETTLED`, `PROCESSING`, `IN_PROGRESS` = something is happening |

HTTP 410 = closed.

```
200 {"session":{"id":5531,"key":"k_abc123","reference_id":1530447712,"amount":3700000,"expires_at":"2026-12-31T12:15:00","status":"EXPIRED"}}
410 {"detail":"gone"}
```

**Repeat:** safe. **Timeout:** 30 s.

#### 4.4 Create refund

`POST /public-api/v1/refunds`

| Field | Notes |
|---|---|
| `pay_reference_id` | the payment's `reference_id` |
| `reference_id` | your **new** int for this refund, 100–2147483646, unique |
| `amount` | amount to give back (not the new total), IRR |
| `description` | text |

The plugin reads nothing from the success body.

```
POST {"pay_reference_id":1530447712,"reference_id":1877001234,"amount":1500000,"description":"بازگشت بخشی از سفارش"}
200 {}
400 {"errors":[{"message":"v1.refund.not_allowed"}]}
```

**Repeat:** unknown. The plugin records the refund before the call and **never sends an unknown one again**. **Timeout:** 30 s.

#### 4.5 Refund status

`GET /public-api/v1/refunds/{reference_id}/status`. No body.

| Response field | Use |
|---|---|
| `adjustment.reference_id`, `adjustment.amount` | must equal your refund |
| `adjustment.pay_id`, `adjustment.pay.reference_id` | must equal the payment |
| `final_status` | value `3` = done; name `FAILED`, `CANCELLED`, `CANCELED`, `REJECTED` = failed; else pending |

404 = no such refund. Never follow a `status_url` offered by a reply. **Repeat:** safe. **Timeout:** 30 s.

```
200 {"adjustment":{"reference_id":1877001234,"amount":1500000,"pay_id":88123,"pay":{"reference_id":1530447712}},"final_status":{"value":3,"name":"SUCCESS"}}
404 {"detail":"not found"}
```

#### 4.6 Refund list and pre-check

`GET /public-api/v1/refunds?pay_reference_id=&pay_id=&per_page=50&cursor=`
`GET /public-api/v1/refunds/can-refund?pay_reference_id=&amount=`
No body.

| Response field | Use |
|---|---|
| `items[].reference_id`, `pay_id`, `amount`, `status` | one refund each |
| `items[].action` | value `1` = `GIVING_TO_USER` (money back to the customer) |
| `has_next_page`, `next_cursor` | paging |
| `can_refund` (second call) | boolean |

```
200 {"items":[{"reference_id":1877001234,"pay_id":88123,"action":{"value":1,"name":"GIVING_TO_USER"},"amount":1500000,"status":{"value":3}}],"has_next_page":false,"next_cursor":""}
401 {"detail":"invalid key"}
200 {"can_refund":true}
```

**Repeat:** safe. **Timeout:** 3 s in the plugin.

---

### 5. Callback

| Item | Value `[S1, UNVERIFIED]` |
|---|---|
| Method | GET or POST (the plugin accepts both; which SalamPay uses is not known) |
| Parameters | those in your `callback_url`. The plugin also accepts `reference_id` / `referenceId` |
| Trust | the plugin ignores posted status, amount and payment id |
| Signature | none |

Rules: load the attempt by `attemptId` from the path; ignore the body; run `confirm` (section 11); answer GET with 302 and POST with `303`. Accept a cross-site POST (no session cookie, no CSRF token).

---

### 6. Code map

No list of SalamPay error codes exists in any source; handling is by HTTP status `[S1, UNVERIFIED]`.

| Reply | Meaning | Create | Inquiry | Refund create | Refund status |
|---|---|---|---|---|---|
| 400, 403, 405, 422 with SalamPay JSON | definite rejection | `failed` | `retryable` + alert | `failed` | `retryable` + alert |
| 401 with SalamPay JSON | bad key | `failed` + alert | `retryable` + alert | `failed` + alert | `retryable` + alert |
| 404 with SalamPay JSON | not found | `failed` + alert | `pending`; `failed` only after confirmed expiry | `failed` | no such refund: `retryable` |
| 409 | reference belongs to another payment | `failed`, new attempt | `retryable` + manual | `retryable` + manual | — |
| 410 (session) | session closed | — | treat as expired | — | — |
| Other 4xx | unknown | `retryable` | `retryable` | `retryable`, do not resend | `retryable` |
| 5xx | unknown | `retryable` (new attempt) | `retryable` | `retryable`, do not resend | `retryable` |
| Timeout / reset | unknown | `retryable` (new attempt) | `retryable` | `retryable`, do not resend | `retryable` |
| Error without SalamPay JSON (proxy page) | says nothing | `retryable` | `retryable` | `retryable`, do not resend | `retryable` |
| Unreadable 2xx body | unknown | `retryable` | `retryable` | `retryable`, do not resend | `retryable` |

---

### 7. Money

- Unit sent: **rials**, integers; toman × 10 `[S1, UNVERIFIED]`.
- Amount must be above 1000 IRR; the plugin lets the merchant raise the minimum, so the real contract minimum is unknown.
- Items must add up: Σ(`unit_price`×`quantity`) − `discount` = `amount`. Shipping and other fees go as an extra item with `id` 0.
- **Proof of amount:** the inquiry returns `amount`. Record `paid` only when status is `3`, `reference_id` matches and `amount` equals what you sent.
- Surcharge, commission, payout: `[NOT DOCUMENTED]`.

---

### 8. Scenarios

| # | Scenario | Handling | Result |
|---|---|---|---|
| 1 | Success, callback | inquiry: status `3`, amount equal | paid |
| 2 | Customer cancels / refused | inquiry: failed name, or 404 while open | failed / pending, then failed |
| 3 | Paid, callback never arrives | job runs the same inquiry | paid |
| 4 | Inquiry times out | nothing was changed; ask again | retryable |
| 5 | Callback twice / concurrent | read-only; record paid once under a lock | already-verified |
| 6 | Forged callback / other ids | only the stored reference is used | no state change |
| 7 | Different or missing amount | never paid | retryable + manual |
| 8 | Verify ok, settle fails | no verify or settle exists | — |
| 9 | Job asks while customer is on the page | 404 or other status | pending |
| 10 | Job asks after deadline | session closed (+10 min) and 404 twice | failed |
| 11 | Token expires | no token; a static key | — |
| 12 | Items do not add up | discount in `discount`; fees as item `id` 0; refuse surcharge until confirmed | — |
| 13 | Full cancel before settle / after / after delivery | refund of the whole amount; no other cancel exists | cancelled when status `3` |
| 14 | Partial, second partial, full | refund(delta 1), wait; refund(delta 2), wait; refund(rest) | cancelled |
| 15 | Refund times out, runs again | stored refund record → status by its reference; never resend | retryable / cancelled |
| 16 | Refund pending after 15 min | normal for an asynchronous refund; keep polling up to 24 h | retryable |
| 17 | Delivery report missing / late / twice | no API: accept and do nothing | paid |

---

### 9. Credit and cart

**Eligibility.** No eligibility call exists. Offer the method above the minimum amount.
**Customer data.** `mobile`, optional.
**Plans.** Not chosen by the merchant.
**Cart rules.** Section 4.1. Your string ids must become integers: use a stable 31-bit hash and put your id in `metadata` (that SalamPay accepts a string there is not proven). `category` is required by the plugin's shape: send one configured value. When a line total does not divide by its quantity, split it into two lines.

**Worked example (two items, 5% surcharge).**

| Line | Calculation | Rials |
|---|---|---|
| Item A | 2 × 1,500,000 | 3,000,000 |
| Item B | 1 × 700,000 | 700,000 |
| Subtotal | | 3,700,000 |
| 5% surcharge, as item `id` 0 | | 185,000 |
| Total | | 3,885,000 |

The plugin would send this surcharge as an extra item. Whether your SalamPay contract allows a surcharge is unknown, so **default to refusing it** and send the request in 4.1 (3,700,000). A 5% discount is `discount: 185000`, `amount: 3515000` with unchanged items.

---

### 10. After payment

- **Full and partial refund** use the same call with the amount to give back. It is asynchronous: record it only when its status is `3`.
- One pending refund per order at a time (plugin rule).
- **Delivery report:** none.

---

### 11. Adapter recommendations

**Store at creation:** `reference_id`, session `id` and `key`, `expiresAt`, `amountIRR`.
**Required extra state:** a refund record written **before** each refund call. Without it, do refunds by hand in the SalamPay panel.

```ts
type Result = "paid" | "already-verified" | "pending" | "failed" | "cancelled" | "retryable";
type Reply = { http: number; own: boolean; body: any };       // own = SalamPay's JSON; http 0 = no reply
type Api = {
  payment(ref: number): Promise<Reply>;
  session(key: string): Promise<Reply>;
  refund(payRef: number, ref: number, amount: number): Promise<Reply>;
  refundStatus(ref: number): Promise<Reply>;
  refunds(payRef: number, payId: number): Promise<{ amount: number; state: string }[] | null>;
};
type Attempt = { reference: number; sessionKey: string | null; amountIRR: number; expiresAt: number; recordedPaid: boolean };
type RefundRecord = { reference: number; amount: number; rejected?: boolean };
type Store = { get(k: string): Promise<RefundRecord | null>; put(k: string, r: RefundRecord): Promise<void> };

const FAILED = ["FAILED", "CANCELLED", "CANCELED", "EXPIRED"];
const value = (s: any) => String((typeof s === "object" && s ? s.value ?? s.id : s) ?? "");
const name = (s: any) => String((typeof s === "object" && s ? s.name : "") ?? "").toUpperCase();
const ok = (r: Reply) => r.http >= 200 && r.http < 300 && !!r.body;
const missing = (r: Reply) => r.http === 404 && r.own;

async function confirm(api: Api, a: Attempt, now = Date.now()): Promise<Result> {
  if (a.recordedPaid) return "already-verified";
  const r = await api.payment(a.reference);
  if (a.sessionKey === null) return missing(r) ? "failed" : "retryable"; // no link was ever issued
  if (missing(r)) {
    const s = await api.session(a.sessionKey);
    const body = s.body?.session ?? s.body;
    const status = typeof body?.status === "string" ? body.status.toUpperCase() : name(body?.status);
    const busy = ["PAID", "SUCCEEDED", "SUCCESS", "COMPLETED", "SETTLED", "PROCESSING", "IN_PROGRESS"].includes(status);
    const closed = (s.http === 410 && s.own) ||
      (ok(s) && !busy && (["EXPIRED", "TIMED_OUT", "TIMEOUT"].includes(status) || now > a.expiresAt + 600_000));
    if (!closed) return "pending";
    const again = await api.payment(a.reference);
    return missing(again) ? "failed" : "retryable";
  }
  if (!ok(r)) return "retryable";
  const p = r.body;
  if (Number(p.reference_id) !== a.reference || Number(p.amount) !== a.amountIRR) return "retryable"; // + manual
  const failed = FAILED.includes(name(p.status));
  if (value(p.status) === "3") return failed ? "retryable" : "paid";
  return failed ? "failed" : "pending";
}

// newTotal = 0 means a full refund. The caller holds a per-attempt lock.
async function refundTo(api: Api, store: Store, a: Attempt, newTotal: number, newRef: () => number): Promise<Result> {
  const key = `${a.reference}:${newTotal}`;
  const saved = await store.get(key);
  if (saved) {
    if (saved.rejected) return "failed";
    const s = await api.refundStatus(saved.reference);
    if (!ok(s)) return "retryable";                               // never send it again
    const adj = s.body.adjustment;
    if (Number(adj?.pay?.reference_id) !== a.reference || Number(adj?.amount) !== saved.amount) return "retryable";
    if (value(s.body.final_status) === "3") return "cancelled";
    return ["FAILED", "CANCELLED", "CANCELED", "REJECTED"].includes(name(s.body.final_status)) ? "failed" : "retryable";
  }
  const p = await api.payment(a.reference);
  if (!ok(p) || Number(p.body.reference_id) !== a.reference) return "retryable";
  const list = await api.refunds(a.reference, Number(p.body.id));
  if (!list || list.some((x) => x.state === "pending")) return "retryable";
  const done = list.filter((x) => x.state === "done").reduce((sum, x) => sum + x.amount, 0);
  const delta = a.amountIRR - done - newTotal;
  if (delta <= 0) return "cancelled";
  const reference = newRef();
  if (!missing(await api.refundStatus(reference))) return "retryable";
  await store.put(key, { reference, amount: delta });             // before the call
  const res = await api.refund(a.reference, reference, delta);
  if (res.own && [400, 401, 403, 404, 405, 422].includes(res.http)) {
    await store.put(key, { reference, amount: delta, rejected: true });
    return "failed";
  }
  return "retryable";                                             // next run reads the status
}
```

- `newRef` returns a random integer in 1000000000–2147483646.
- `refunds()` must read every page and map each item to `done` (status value `3`), `failed` (a failed name) or `pending`.
- Create: any reply other than a valid session means no redirect; end the attempt (`retryable` or `failed` per section 6).
- A refund record whose status stays 404 means the request never arrived or is still unseen: it is never re-sent automatically; a person checks the panel.
- Timeouts: 30 s; in a request handler use 15 s and let the job finish.
- Keep the whole provider behind a feature flag until section 14 is closed.

---

### 12. Problems for the consumer

1. **No authoritative source** (the block itself).
2. **Integer references:** your string attempt ids cannot be used; store a generated int32.
3. **Refunds need stored state** and give a delta, not a new total.
4. **Refunds are asynchronous** and can outlast your 5 tries over 15 minutes. Allow about 24 hours.
5. **No eligibility check:** the customer learns of refusal only on SalamPay.
6. **Integer item and category ids** are expected.
7. **No test environment:** first test is with real money.
8. **Unknown business rules:** who may register, surcharge, minimum, fees.
9. **The source is moving:** the plugin's readme describes a migration of stores to a successor plugin, «همسلام», so the gateway code or contract may change.

---

### 13. Critical facts

| Id | Fact | Status | Evidence | Sources |
|---|---|---|---|---|
| F1 | Base URL | UNVERIFIED | `https://salam-pay-api.basalam.com` | S1 |
| F2 | Static key header | UNVERIFIED | `'X-Client-Secret' => $this->secret` | S1 |
| F3 | Create session endpoint and echo fields | UNVERIFIED | `/public-api/v1/sessions` | S1 |
| F4 | Customer page URL | UNVERIFIED | `payment-interface/` | S1 |
| F5 | `reference_id` is a signed int32 | UNVERIFIED | `random_int(1000000000, 2147483647)` | S1 |
| F6 | 409 = reference conflict | UNVERIFIED | `=== 409` | S1 |
| F7 | Inquiry by reference | UNVERIFIED | `/public-api/v1/payments/references/` | S1 |
| F8 | Status value `3` = paid | UNVERIFIED | `if ($status === '3')` | S1 |
| F9 | Failed status names | UNVERIFIED | `['FAILED', 'CANCELLED', 'CANCELED', 'EXPIRED']` | S1 |
| F10 | No verify or settle step | UNVERIFIED | the client's only POSTs: `createSession`, `refund` | S1 |
| F11 | Session expiry rules and time zone | UNVERIFIED | `new \DateTimeZone('Asia/Tehran')` | S1 |
| F12 | Amounts in rials, above 1000 | UNVERIFIED | `MINIMUM_RIAL = 1001` | S1 |
| F13 | Refund create body | UNVERIFIED | `'pay_reference_id' => $reference` | S1 |
| F14 | Refund is asynchronous, value `3` = done | UNVERIFIED | "Refund acceptance is pending, not settlement" | S1, S2 |
| F15 | Callback data is untrusted and unsigned | UNVERIFIED | `'methods' => ['GET', 'POST']` | S1 |
| F16 | Publisher of the plugin | UNVERIFIED | `Author: Woosalam Dev`, `https://hamsalam.ir/wp` | S1, S2 |
| F17 | Public API documentation | NOT DOCUMENTED | `/docs` returned 404 | S3 |
| F18 | Integration contract file | NOT DOCUMENTED | "See docs/salam-pay.md for the integration contract" (file not shipped) | S1 |
| F19 | Sandbox, IP rules, surcharge, fees, eligibility | NOT DOCUMENTED | looked in S1, S2 | S1, S2 |
| F20 | Behaviour of a repeated refund request | NOT DOCUMENTED | the plugin never repeats one | S1 |

---

### 14. Open items

Most harmful first. Commands are for **you** to run; none were run. They use real money.

| # | Facts | Risk | Safe default | How to close |
|---|---|---|---|---|
| 1 | F8, F9 | goods without payment, or paid order lost | feature flag off | T1–T2, Q1 |
| 2 | F16, F17, F18 | whole adapter rests on guesswork | feature flag off | Q2 |
| 3 | F20, F13, F14 | double refund | never resend | Q3 |
| 4 | F11 | early `failed` | 10-minute grace, two 404s | Q4 |
| 5 | F1–F7, F10, F12, F15 | integration fails | follow the plugin | T1–T2 |
| 6 | F19 | contract breach, no safe testing | refuse surcharge; small test purchase | Q5 |

**T1 — create** (no charge unless paid):

```bash
SP=https://salam-pay-api.basalam.com
curl -sS -i -X POST "$SP/public-api/v1/sessions" \
  -H "X-Client-Secret: $SP_KEY" -H 'Content-Type: application/json' \
  -d '{"amount":1000000,"reference_id":1500000001,"callback_url":"https://YOUR-SHOP/payment/callback/probe-1",
       "items":[{"id":1,"title":"test","category":{"id":1,"title":"test"},"unit_price":1000000,"quantity":1,"metadata":{}}],
       "discount":0,"metadata":{"integration":"probe"}}'
```

**T2 — status before and after paying** (run before opening the page, then after paying):

```bash
curl -sS -i "$SP/public-api/v1/payments/references/1500000001" -H "X-Client-Secret: $SP_KEY"
```

**T3 — refund that purchase** (run once), then read its status:

```bash
curl -sS -i -X POST "$SP/public-api/v1/refunds" \
  -H "X-Client-Secret: $SP_KEY" -H 'Content-Type: application/json' \
  -d '{"pay_reference_id":1500000001,"reference_id":1500000002,"amount":1000000,"description":"test"}'
curl -sS -i "$SP/public-api/v1/refunds/1500000002/status" -H "X-Client-Secret: $SP_KEY"
```

**Support questions (Persian):**

- **Q1.** «در پاسخ استعلام پرداخت، چه مقادیری برای status وجود دارد و کدام یک یعنی پرداخت قطعی؟»
- **Q2.** «مستندات رسمی درگاه سلام‌پی برای سایت اختصاصی را دارید؟ آیا افزونه‌ی ووسلام را خود باسلام منتشر می‌کند و می‌توان به رفتار آن استناد کرد؟»
- **Q3.** «اگر درخواست بازگشت وجه با همان reference_id دوباره ارسال شود چه می‌شود؟»
- **Q4.** «عمر نشست پرداخت چقدر است و expires_at در چه منطقه‌ی زمانی است؟ آیا ممکن است پرداختی بعد از انقضا ثبت شود؟»
- **Q5.** «محیط تست، محدودیت IP، شرایط پذیرندگی، حداقل مبلغ، کارمزد و امکان افزودن کارمزد به مشتری چگونه است؟»

---

### 15. Sources

Access date for all: 2026-12-31.

| Id | Source | Publisher | Version / commit, date | Grade |
|---|---|---|---|---|
| S1 | https://github.com/WordPressBugBounty/plugins-sync-basalam (`includes/SalamPay/`, `readme.txt`) | "Woosalam Dev" (mirror of the wordpress.org plugin) | v1.10.64; f62c4f7, 2026-12-30 | C |
| S2 | https://wordpress.org/plugins/sync-basalam/ | contributor "hamsalam" | copy stored 2026-12-30 | C |
| S3 | https://salam-pay-api.basalam.com/docs (returned 404) | — | — | — |

**Checked and not used as evidence:** the seller panel login page (`salampay-seller.basalam.com`), Basalam blog posts on marketplace and in-person SalamPay, the app-store payment documentation on `developers.basalam.com`. A GitHub search found no second implementation of this gateway.
