# Canonical File & Directory Structure Standard

File role suffixes, naming conventions, and file placement rules defined by the nexload-way doctrine for engineering teams and autonomous agents.

**Topic:** ecosystem
**Canonical page:** https://gecut.github.io/nexload-sdk/standards/file-structure/
This standard defines canonical file naming and placement across the Nexload SDK ecosystem. Autonomous agents and human engineers must follow the `nexload-way` roles and the generated role table below when creating, refactoring, or modernizing packages and applications.

***

## Core Architectural Principles

1. **Predictable Discovery**: A developer or agent inspecting `src/` should grasp module boundaries within 10 seconds.
2. **Explicit Dependency Flow**: Dependencies flow inward; internal helper utilities never leak through root barrel exports.
3. **Mandatory Kebab-Case**: Every file and folder name uses `kebab-case`. Never use `camelCase` or `PascalCase` filenames.
4. **Co-location of Tests**: Unit tests live directly adjacent to the unit under test (e.g., `pricing.service.ts` and `pricing.service.test.ts`) or in a dedicated `test/` folder for integration suites.
5. **Private Boundary Markers**: Internal submodules or implementation details not meant for consumer import are prefixed with `_` or placed in `internal/`.

***

## File Roles & Naming

File layout, role suffixes and naming follow the `nexload-way` skill (`skills/nexload/way/`); do not hand-write layouts from this page.
Run `nexload-doctrine verify` from `@nexload-sdk/eslint-config` to check a tree against the same manifest.

Load the `nexload-way` skill before creating, renaming or moving files. The table below is generated from its manifest.

| role | ext | meaning | folders | example | symbol |
| --- | --- | --- | --- | --- | --- |
| `page` | `tsx` | Renders a full page | `modules/<feature>/` | `checkout.page.tsx` | `CheckoutPage` |
| `layout` | `tsx` | Shared frame for several pages of a module | `modules/<feature>/` | `account.layout.tsx` | `AccountLayout` |
| `skeleton` | `tsx` | Loading state of a page or section | `next to its page` | `checkout.skeleton.tsx` | `CheckoutSkeleton` |
| `comp` | `tsx` | React component (prefix \_ when private to the module) | `modules/<feature>/ or shared/ui/` | `modules/products/card.comp.tsx` | `ProductCard` |
| `hook` | `ts` | React hook | `modules/<feature>/` | `modules/carts/state.hook.ts` | `useCartState` |
| `provider` | `tsx` | React context provider | `modules/<feature>/` | `modules/carts/cart.provider.tsx` | `CartProvider` |
| `util` | `ts` | Pure helper function | `next to the module with _, or shared/lib/` | `shared/lib/slug.util.ts` | `formatSlug` |
| `schema` | `ts` | Zod validation schema | `modules/<feature>/` | `modules/orders/checkout.schema.ts` | `checkoutSchema` |
| `adapter` | `ts` | Connects to an external service (gateway, SMS) | `modules/<domain>/` | `modules/payments/zibal.adapter.ts` | `createZibalAdapter` |
| `service` | `ts` | Runs domain logic or a use case | `modules/<domain>/` | `modules/orders/pricing.service.ts` | `calcOrderTotal` |
| `router` | `ts` | Registers RPC or HTTP routes | `modules/<domain>/` | `modules/payments/payment.router.ts` | `paymentRouter` |
| `mapper` | `ts` | Converts data between layers | `modules/<domain>/` | `modules/products/product.mapper.ts` | `toProductDto` |
| `dto` | `ts` | Describes the input or output of an endpoint | `modules/<domain>/` | `modules/customers/create.dto.ts` | `CreateCustomerDto` |
| `contract` | `ts` | API contract between apps | `packages/contracts/src/` | `catalog.contract.ts` | `catalogContract` |
| `entity` | `ts` | Canonical model of an entity | `packages/schema/src/<domain>/` | `payments/payment.entity.ts` | `paymentEntity` |
| `collection` | `ts` | Payload collection | `modules/<domain>/` | `modules/orders/order.collection.ts` | `Orders` |
| `global` | `ts` | Payload global | `modules/<domain>/` | `modules/settings/store.global.ts` | `StoreSettings` |
| `before-validate` | `ts` | Payload collection beforeValidate hook (module-private) | `next to the collection` | `_<what>.before-validate.ts` | `verb-named function` |
| `before-change` | `ts` | Payload collection beforeChange hook (module-private) | `next to the collection` | `_total.before-change.ts` | `computeOrderTotal` |
| `after-change` | `ts` | Payload collection afterChange hook (module-private) | `next to the collection` | `_<what>.after-change.ts` | `verb-named function` |
| `after-read` | `ts` | Payload collection afterRead hook (module-private) | `next to the collection` | `_<what>.after-read.ts` | `verb-named function` |
| `after-delete` | `ts` | Payload collection afterDelete hook (module-private) | `next to the collection` | `_<what>.after-delete.ts` | `verb-named function` |
| `access` | `ts` | Payload access rule | `modules/<domain>/` | `modules/customers/customer.access.ts` | `customerAccess` |
| `operations` | `ts` | Typed operations on the Payload Local API | `modules/<domain>/` | `modules/payments/payment.operations.ts` | `paymentOperations` |
| `job` | `ts` | Background job or task | `modules/<domain>/` | `modules/orders/expiry.job.ts` | `orderExpiryJob` |
| `endpoint` | `ts` | Custom endpoint | `modules/<domain>/` | `modules/catalog/preview.endpoint.ts` | `catalogPreviewEndpoint` |
| `types` | `ts` | Types only | `next to the owner` | `modules/products/card.types.ts` | `ProductCardProps` |
| `constants` | `ts` | Module constants | `modules/<feature>/` | `modules/shop/shop.constants.ts` | `shopPageSize` |
| `errors` | `ts` | Module error classes or codes | `modules/<domain>/` | `modules/payments/payment.errors.ts` | `PaymentDeclinedError` |

***

## Anti-Patterns to Avoid

* ❌ **Deep Relative Import Leaks**: Importing across sibling boundaries like `../../../../feature-a/internal/utils`. Always import via published subpath or feature index.
* ❌ **Mixed Case Filenames**: Files like `UserProfile.tsx` or `dataFetcher.ts`. Use `user-profile.tsx` and `data-fetcher.ts`.
* ❌ **Barrel Bloat**: Re-exporting every private function in `src/index.ts`. Only export public interfaces, contracts, and entry functions.
* ❌ **Circular Dependencies**: Cycles between `types.ts` and implementation files. Types must remain leaf nodes.
