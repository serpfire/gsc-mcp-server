# Building the GSC MCP Server

Presented by SEOLoop. A Model Context Protocol (MCP) server, run locally over stdio or remotely on Cloudflare Workers, that connects Claude to the Google Search Console API, with local SQLite caching and built-in SEO analysis tools.

**Repo:** https://github.com/serpfire/gsc-mcp-server

---

## Stack

| Component | Library | Purpose |
|-----------|---------|---------|
| Runtime | Node.js 18+ (ES modules) | Server runtime |
| MCP SDK | `@modelcontextprotocol/sdk` | MCP protocol implementation |
| Database | `better-sqlite3` | Local data caching |
| Google API | `googleapis` | GSC API access |
| Validation | `zod` | Tool input schema validation |
| Auth | Google OAuth 2.0 | Browser-based consent flow with token persistence |

---

## Architecture

```
src/
├── index.js              # Entry point (stdio transport)
├── server.js             # MCP server setup, registers tools/resources/prompts
├── http.js               # HTTP transport (hosted mode, optional)
├── resources.js          # MCP resources (verified-sites list)
├── prompts.js            # MCP prompts (guided SEO workflows)
├── auth/
│   └── oauth.js          # OAuth: check env → check file → browser auth → token refresh
├── db/
│   ├── adapter.js        # Abstract DB interface
│   ├── sqlite-adapter.js # SQLite implementation (better-sqlite3)
│   ├── bigquery-adapter.js # BigQuery implementation (optional, for pipeline)
│   └── schema.js         # Migration runner
├── gsc/                  # Thin wrappers around googleapis
│   ├── client.js         # Create authenticated client
│   ├── sites.js          # list/get sites
│   ├── search-analytics.js  # Query with dimensions/filters/pagination
│   ├── sitemaps.js       # CRUD sitemaps
│   └── url-inspection.js # URL inspection API
├── tools/                # One file per tool category, each exports a register function
├── analysis/             # Business logic for SEO analysis
│   ├── sync.js           # Paginated GSC → SQLite sync (25K rows/page, incremental)
│   ├── low-hanging-fruit.js
│   ├── cannibalization.js
│   ├── trending.js
│   ├── traffic-drop.js
│   ├── group-performance.js
│   ├── groups/
│   │   └── manager.js    # Group CRUD with regex rules (OR/AND/NOT combinators)
│   ├── semantic/
│   │   └── discover.js   # Query clustering algorithm
│   ├── auto-segment.js   # Auto-detect URL path segments
│   └── auto-group.js     # Auto-detect query groups (brand, intent, n-grams)
└── utils/
    ├── constants.js      # Rate limits, defaults
    ├── errors.js         # Error normalization
    ├── logger.js         # Structured logging to stderr
    └── rate-limiter.js   # Token bucket rate limiter
```

---

## Prerequisites

1. **Node.js 18+** installed
2. **Google Cloud Project** with Search Console API enabled
3. **OAuth 2.0 Client ID** (Desktop or Web application type) from Google Cloud Console

### Creating Google OAuth Credentials

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create or select a project
3. Enable the **Google Search Console API**
4. Go to **APIs & Services > Credentials**
5. Create an **OAuth 2.0 Client ID** (application type: Desktop)
6. Note your **Client ID** and **Client Secret**

---

## Installation

```bash
git clone https://github.com/serpfire/gsc-mcp-server.git
cd gsc-mcp-server
npm install
```

---

## Configuration

### Register with Claude Code

Add to your `.mcp.json` (project root or `~/.claude/.mcp.json` for global):

```json
{
  "mcpServers": {
    "gsc": {
      "command": "node",
      "args": ["/absolute/path/to/gsc-mcp-server/src/index.js"],
      "env": {
        "GSC_OAUTH_CLIENT_ID": "<your-client-id>",
        "GSC_OAUTH_CLIENT_SECRET": "<your-client-secret>"
      }
    }
  }
}
```

### Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GSC_OAUTH_CLIENT_ID` | Yes (OAuth) | — | Google OAuth client ID |
| `GSC_OAUTH_CLIENT_SECRET` | Yes (OAuth) | — | Google OAuth client secret |
| `GSC_OAUTH_REFRESH_TOKEN` | No | — | Pre-stored refresh token (skips browser auth) |
| `GSC_SERVICE_ACCOUNT_KEY_PATH` | No | — | Path to service account JSON key (alternative to OAuth) |
| `GSC_AUTH_MODE` | No | auto-detect | Force `oauth` or `service_account` |
| `GSC_DB_PATH` | No | `~/.gsc-mcp/data.db` | SQLite database file path |
| `GSC_DB_BACKEND` | No | `sqlite` | `sqlite` or `bigquery` |
| `GSC_API_SCOPES` | No | `webmasters.readonly` | Comma-separated Google API scopes |
| `LOG_LEVEL` | No | `info` | Logging level |

---

## Authentication Flow

On first run, the server authenticates via this priority chain:

1. Check `GSC_OAUTH_REFRESH_TOKEN` env var
2. Check `~/.gsc-mcp/tokens.json` for saved tokens
3. If neither exists: start a local callback server on **port 3847**, generate an auth URL, open your browser, capture the callback code, exchange for tokens, and save to `~/.gsc-mcp/tokens.json`

All API calls are wrapped with auto-recovery: if a token is revoked, re-auth is triggered automatically. Use the `switch_account` tool to manually re-authenticate.

---

## SQLite Schema

The local database (`~/.gsc-mcp/data.db`) has 6 tables:

### `performance` (core data)
```sql
site_url    TEXT NOT NULL
query       TEXT NOT NULL
page        TEXT NOT NULL
date        TEXT NOT NULL
clicks      REAL DEFAULT 0
impressions REAL DEFAULT 0
ctr         REAL DEFAULT 0
position    REAL DEFAULT 0
UNIQUE(site_url, query, page, date)
```
Indexes on: position+impressions, query+page, page, date, and a composite (site_url, date, query, page).

### `sync_runs` (incremental sync tracking)
```sql
site_url    TEXT NOT NULL
start_date  TEXT NOT NULL
end_date    TEXT NOT NULL
row_count   INTEGER NOT NULL
synced_at   TEXT DEFAULT NOW
duration_ms INTEGER
UNIQUE(site_url, start_date, end_date)
```

### `groups` (user-defined segments)
```sql
site_url    TEXT NOT NULL
name        TEXT NOT NULL
dimension   TEXT NOT NULL CHECK(dimension IN ('page', 'query'))
description TEXT
UNIQUE(site_url, name, dimension)
```

### `group_rules` (regex patterns per group)
```sql
group_id    INTEGER REFERENCES groups(id) ON DELETE CASCADE
combinator  TEXT DEFAULT 'OR' CHECK(combinator IN ('OR', 'AND', 'NOT'))
pattern     TEXT NOT NULL
sort_order  INTEGER NOT NULL DEFAULT 0
UNIQUE(group_id, sort_order)
```

### `query_similarity` (precomputed similarity scores)
```sql
site_url    TEXT NOT NULL
query_a     TEXT NOT NULL
query_b     TEXT NOT NULL
similarity  REAL NOT NULL
method      TEXT NOT NULL
CHECK(query_a < query_b)
UNIQUE(site_url, query_a, query_b, method)
```

### `semantic_clusters` (discovered query clusters)
```sql
site_url      TEXT NOT NULL
cluster_id    INTEGER NOT NULL
cluster_label TEXT NOT NULL
query         TEXT NOT NULL
score         REAL NOT NULL
UNIQUE(site_url, cluster_id, query)
```

---

## Tools Reference (29 tools locally; core + generative AI tools on Cloudflare Workers)

### GSC API Passthrough

| Tool | Description | Rate Limit |
|------|-------------|------------|
| `list_sites` | List all verified sites and domain properties | 60 QPM |
| `get_site` | Get details for a specific site | 60 QPM |
| `query_search_analytics` | Query performance data (clicks, impressions, CTR, position) with dimensions, filters, date ranges, search types | 1200 QPM |
| `inspect_url` | Check URL index status (crawling, indexing, mobile usability, rich results) | 2000/day |
| `list_sitemaps` | List all sitemaps with status | 60 QPM |
| `get_sitemap` | Get sitemap details | 60 QPM |
| `submit_sitemap` | Submit a new sitemap | 60 QPM |
| `delete_sitemap` | Remove sitemap from tracking | 60 QPM |
| `query_generative_ai_performance` | Generative AI (AI Overviews / AI Mode) clicks, impressions, CTR by date/page/country/device | 1200 QPM |
| `compare_generative_ai_vs_overall` | AI vs. overall performance with AI share of clicks/impressions | 1200 QPM |
| `get_generative_ai_overview` | AI totals, share, previous-period change, top pages, daily trend | 1200 QPM |
| `sync_search_data` | Bulk fetch all GSC data into SQLite (paginated at 25K rows, incremental, force option) | 1200 QPM |
| `switch_account` | Clear tokens and re-authenticate | — |

### SEO Analysis (runs against local SQLite cache)

| Tool | Description | Algorithm |
|------|-------------|-----------|
| `find_low_hanging_fruit` | Queries at positions 2-20 with high impressions, low CTR | Score: `impressions x (21 - position) x (1 - CTR)` |
| `detect_cannibalization` | Keywords ranking on 2+ URLs | HHI on click share. Recommends: REDIRECT_OTHERS, CONSOLIDATE, or DIFFERENTIATE |
| `find_trending_queries` | Growth/decline in query performance | Period-over-period or YoY. Configurable: 7/14/28/30/90 days. Detects new/lost queries |
| `find_trending_pages` | Growth/decline in page performance | Same algorithm as trending queries |
| `analyze_traffic_drop` | Diagnose traffic drops after a specific date | Analyzes: site-level, GBP vs organic, query groups, URL segments, brand vs non-brand |
| `get_group_performance` | Aggregated metrics by group | Shows clicks, impressions, CTR, position, share % per group |

### Group Management

| Tool | Description |
|------|-------------|
| `create_group` | Create a query or page segment with regex rules (OR/AND/NOT combinators) |
| `list_groups` | List all groups for a site, optionally filtered by dimension |
| `get_group` | Get group details including all rules |
| `update_group` | Update group description and/or rules |
| `delete_group` | Delete a group and all its rules |
| `test_group` | Test a group against cached data: match count, match rate, sample matches/non-matches |

### Auto-Discovery

| Tool | Description | Algorithm |
|------|-------------|-----------|
| `discover_query_groups` | Semantic query clustering | Word overlap (25%) + n-gram similarity (15%) + page co-occurrence (60%). Connected components. Threshold: 0.3 |
| `promote_cluster_to_group` | Convert a discovered cluster into a named group | Creates group with regex patterns from cluster queries |
| `auto_segment_pages` | Auto-detect URL path segments | Analyzes directory patterns. Min 5 pages/segment. Dry-run mode |
| `auto_group_queries` | Auto-detect query groups | Detects: brand, topic n-grams, intent (local/informational/commercial/comparison). Min 10 queries/group. Dry-run mode |

---

## MCP Resources

| Resource | URI | Description |
|----------|-----|-------------|
| `verified-sites` | `sites://list` | All verified GSC sites for discovery |

---

## MCP Prompts (Guided Workflows)

| Prompt | Description |
|--------|-------------|
| `seo_performance_analysis` | Guided analysis: top queries, pages, CTR, device breakdown, trends |
| `index_coverage_check` | Systematic URL indexation check |
| `seo_opportunity_analysis` | Full workflow: sync data, low-hanging fruit, cannibalization, trends, group performance |

---

## Key Implementation Details

### Core Value Proposition

Sync GSC data locally once with `sync_search_data`, then run unlimited analysis queries against SQLite with zero API cost.

### Incremental Sync

The `sync_runs` table tracks which date ranges have already been synced per site. Subsequent syncs only fetch missing dates. Use the `force` option to re-sync existing ranges.

### Group Matching Logic

Rules apply in sort order with combinators:
1. **OR** rules build the base matching set (any pattern matches)
2. **AND** rules narrow the set (all must match)
3. **NOT** rules exclude from the set

SQLite uses a custom `REGEXP()` function registered at startup for regex pattern matching.

### Rate Limiting

Token bucket implementation per API endpoint:
- Search Analytics: 1200 queries per minute
- Sites/Sitemaps: 60 queries per minute
- URL Inspection: 2000 per day

### Error Handling

- Google API errors are normalized into MCP error format with helpful hints
- Token revocation triggers automatic re-authentication
- All errors include structured context for debugging

### Immutability

All database operations return new objects. No mutation of inputs or shared state.

---

## Running

### Local (stdio, for Claude Code)

```bash
node src/index.js
```

Connects automatically when Claude Code starts with the `.mcp.json` configuration.

### HTTP (hosted mode, optional)

```bash
PORT=3000 node src/http.js
```

Routes:
- `POST/GET/DELETE /mcp` — MCP Streamable HTTP protocol
- `GET /health` — Health check

---

## Typical Workflow

1. **Connect:** Claude starts the MCP server via `.mcp.json`
2. **Authenticate:** First run opens browser for Google OAuth consent
3. **List sites:** Use `list_sites` to see available GSC properties
4. **Sync data:** Run `sync_search_data` for a site to cache data locally
5. **Analyze:** Run any analysis tool against the local cache:
   - `find_low_hanging_fruit` for quick-win opportunities
   - `detect_cannibalization` for keyword conflicts
   - `find_trending_queries` / `find_trending_pages` for momentum
   - `analyze_traffic_drop` for diagnosing declines
6. **Segment:** Create groups with `create_group` or auto-discover with `auto_segment_pages` / `auto_group_queries`
7. **Monitor:** Use `get_group_performance` to track segments over time
