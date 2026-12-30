import { toSeoSite } from "@nexload-sdk/seo";
import { resolveJsonLd } from "@nexload-sdk/seo/next";

const site = toSeoSite({}, { url: "https://one.example" });

/** A static page with a price that the package refuses. Its warning must leave the page static. */
export default function ProductPage() {
  const jsonLd = resolveJsonLd(
    {
      id: "cup",
      path: "/product",
      title: "Cup",
      meta: {},
      entity: { kind: "product", sku: "cup", images: [], inStock: true, price: { amount: -5, unit: "IRT" } },
    },
    site,
  );

  return jsonLd ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} /> : null;
}
