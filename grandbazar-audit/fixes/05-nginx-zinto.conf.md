# Nginx SEO Proxy & Canonical Redirect Fix for `zinto.in`

1. **Redirect `www.zinto.in` -> `zinto.in` (301)**:
```nginx
server {
    listen 443 ssl;
    server_name www.zinto.in;
    return 301 https://zinto.in$request_uri;
}
```

2. **Proxy `/robots.txt`, `/sitemap.xml`, and `/sitemaps/` to the Node backend** (and add security headers):
```nginx
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "SAMEORIGIN" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;

location = /robots.txt {
    proxy_pass http://127.0.0.1:PORT; # same upstream as /api
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}

location = /sitemap.xml {
    proxy_pass http://127.0.0.1:PORT;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}

location ^~ /sitemaps/ {
    proxy_pass http://127.0.0.1:PORT;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

3. **Important Order of Operations**:
Fix `backend/app/services/seo/dynamicRendererService.js` (per `03-dynamic-renderer-fix.md`) **before** routing bot user-agents in Nginx to the backend.
