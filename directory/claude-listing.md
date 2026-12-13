# Claude Connectors Directory listing (draft)

Submit at https://claude.ai/directory/manage → Submit new → MCP connector.

- **Server URL:** https://gsc-mcp-server.noah-e06.workers.dev/mcp (switch to the custom domain first if we add one; the URL is what users connect to)
- **Name:** Google Search Console by SEOLoop
- **One-liner (≤200):** Ask Claude about your Google Search Console data, including traffic from Google's AI Overviews and AI Mode, URL index status and sitemaps.
- **Description (≤2,000):** Connect Claude to the Search Console properties your Google account can access. Ask about clicks, impressions, CTR and position by query, page, date, country or device. Measure how much of your traffic comes from Google's generative AI features (AI Overviews and AI Mode) and how it compares with overall search, using the Search Console API's generative AI data. Check whether a URL is indexed, and review your sitemaps. Read-only by default. Presented by SEOLoop.
- **Categories:** Marketing, Analytics
- **Documentation URL:** https://gsc-mcp-server.noah-e06.workers.dev/docs
- **Privacy policy URL:** https://gsc-mcp-server.noah-e06.workers.dev/privacy
- **Support contact:** TODO (support email)
- **Icon:** PNG or JPEG, 64–128 px, under 10 KB (TODO: SEOLoop logo)
- **Use cases:** SEO reporting, AI search visibility tracking, indexing checks. Users need a Google account with Search Console access. Reads data; can write only sitemaps if write scope is enabled (off by default).
- **Authentication:** OAuth 2.0, required. Dynamic client registration; no client to enter in the portal.
- **Data handling:** Third-party API (Google Search Console), accessed with the user's own authorization. No health data, no sponsored content.
- **Test account:** a Google account with a populated Search Console property, shared only with reviewers in the portal. The Google consent screen must allow that account (published app, or the account added as a test user).
