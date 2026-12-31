/** A stand-in for SnappPay's API with the states that its document names. `steps` changes what single calls do. */
export function fakeSnapppay({ login = { status: 200, body: { access_token: "token-1", token_type: "bearer", expires_in: 3600 } }, eligible = { eligible: true, title_message: "۴ قسط", description: "بدون کارمزد" } } = {}) {
  const payments = new Map();
  const calls = [];
  const steps = {};
  const ok = (response) => Response.json({ successful: true, response });
  const refuse = (errorCode, status = 400) => Response.json({ successful: false, errorData: { errorCode, message: "x", data: null } }, { status });
  /** What the steps do when nothing is planned: from which status to which one. */
  const moves = { verify: ["PENDING", "VERIFY"], settle: ["VERIFY", "SETTLE"], cancel: ["SETTLE", "CANCEL"], update: ["SETTLE", "SETTLE"] };

  async function fetch(input, init) {
    const url = new URL(input);
    const name = url.pathname.split("/").at(-1);
    const body = init.headers["Content-Type"] === "application/json" ? JSON.parse(init.body) : init.body;

    calls.push({ name, url: String(url), method: init.method, headers: init.headers, body });

    const planned = steps[name]?.shift();

    if (planned instanceof Error) throw planned;
    if (planned?.before) return planned.before();
    if (name === "token" && url.pathname.includes("/oauth/")) return Response.json(login.body, { status: login.status });
    if (init.headers.Authorization !== "Bearer token-1") return refuse(1003, 401);
    if (name === "eligible") return ok(eligible);
    if (name === "token") {
      const paymentToken = `pt-${payments.size + 1}`;

      payments.set(paymentToken, { transactionId: body.transactionId, status: "PENDING", amount: body.amount });

      return ok({ paymentToken, paymentPageUrl: `https://pay.snapppay.test/?token=${paymentToken}` });
    }

    const payment = payments.get(name === "status" ? url.searchParams.get("paymentToken") : body.paymentToken);

    if (!payment) return refuse(1007, 404);
    if (name === "status") return ok(payment);

    const [from, to] = moves[name];

    if (payment.status !== from) return refuse(1011);
    if (name === "update" && body.amount >= payment.amount) return refuse(1042);

    payment.status = to;
    if (name === "update") payment.amount = body.amount;
    // Done, but the answer is lost.
    if (planned?.after) throw planned.after;

    return ok({ transactionId: payment.transactionId });
  }

  return { fetch, calls, payments, steps, names: () => calls.map((call) => call.name) };
}

export const connectionLost = () => new TypeError("fetch failed", { cause: Object.assign(new Error("socket"), { code: "UND_ERR_SOCKET" }) });
