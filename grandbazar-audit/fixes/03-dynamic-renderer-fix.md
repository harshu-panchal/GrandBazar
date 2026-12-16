# Fix for `backend/app/services/seo/dynamicRendererService.js`

1. **Do NOT HTML-escape JSON-LD** (`line 150`). Replace:
```js
<script type="application/ld+json">${escapeHtml(JSON.stringify(seo.jsonLd || {}))}</script>
```
with:
```js
<script type="application/ld+json">${JSON.stringify(seo.jsonLd || {}).replace(/</g, "\\u003c")}</script>
```

2. **Remove the infinite bot reload** (`line 154`):
Delete `<script>window.location.replace(${JSON.stringify(pathname)});</script>` and render semantic HTML inside `<body>`:
```html
<body>
  <main>
    <h1>${escapeHtml(seo.title)}</h1>
    <p>${escapeHtml(seo.description)}</p>
    ${seo.image ? `<img src="${escapeHtml(seo.image)}" alt="${escapeHtml(seo.title)}" />` : ""}
    <p><a href="${escapeHtml(canonicalUrl)}">View on site</a></p>
  </main>
</body>
```
