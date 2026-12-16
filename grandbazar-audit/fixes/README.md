# Ready-to-Paste Fix Kit

## TO CONFIRM Before Deploying
- **Canonical Domain:** Replace `TO-CONFIRM-DOMAIN` / `your-production-domain.com` with your live production domain.
- **Canonical Brand Name:** Confirm whether the public brand is **Grand Bazar** or **Zinto** (`frontend/index.html` currently uses `Zinto`, while pages and backend SEO services use `Grand Bazar`).
- **Off-Site Profiles & Contact:** Fill in `sameAs` social URLs and `contactPoint.email` in `01-organization-schema.jsonld`.

## Files
- `01-organization-schema.jsonld`: Organization structured data for homepage.
- `02-robots-and-llms.txt`: Updated `robots.txt` rules + starter `llms.txt`.
- `03-dynamic-renderer-fix.md`: Patch instructions for `backend/app/services/seo/dynamicRendererService.js`.
- `04-titles-and-descriptions.csv`: Recommended titles, descriptions, and `robots` directives per route.
