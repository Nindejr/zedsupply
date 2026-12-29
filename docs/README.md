<img src="../assets/brand/logo-print.png" alt="Zed Supply" width="260">

# Zed Supply manuals and guides

| Document | For | Published |
| --- | --- | --- |
| [Buyer guide](guides/buyer-guide.md) | Buyers | On the website at `shop/guides/buyers/` |
| [Seller manual](guides/seller-manual.md) | Sellers and their store teams | On the website at `shop/guides/sellers/` |
| [Staff admin manual](manuals/staff-admin-manual.md) | Zed Supply staff, by role | Here only |
| [Training manual](manuals/training-manual.md) | Trainers, new staff and new sellers | Here only |
| [Owner handbook](manuals/owner-handbook.md) | The owner | Here only |

Technical references stay at the top of the repository: `PRODUCTION-READINESS.md`, `ANALYTICS.md`, `INTEGRATION-READINESS.md`, `PRODUCT-FEATURES.md` and `db/README.md`.

## Keeping them current

- Update the affected manuals **in the same change** as any feature, screen, role, rule or wording they describe, and say so in the change's summary.
- Write for the reader named above, in plain language; use the words that appear on screen, in **bold**.
- Policies (returns, delivery costs, complaints) live in `help.html`; link to them instead of repeating them.
- The repository is public: never include passwords, keys, recovery codes, bank details or private business documents.
- The guides are built into web pages by `npm run release` (or `npm run build:storefront`). Each guide needs a `# ` title and a `<!-- description: … -->` line. The build supports headings, paragraphs, lists, tables, notes (`> `), **bold**, `code` and links (relative or https only).
- Update the "last updated" line at the top of each manual you change.
- Every manual starts with the Zed Supply logo line (`assets/brand/logo-print.png`). The website guides leave it out because the page has its own header.
- Anything that can be printed, saved as PDF or downloaded as a report carries the Zed Supply logo: printed pages get it from `css/style.css`, analytics chart pictures and Excel files add it when they're made, and receipts have their own logo header. New documents and reports must do the same.
