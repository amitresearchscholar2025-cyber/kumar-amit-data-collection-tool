# KumarAmit Data Collection Tool

> **Smart Research. Accurate Data. Better Analysis.**

A zero-cost, local-first, offline-first Geographical Field Data Collection, Survey Management, Data Quality, Statistical Analysis, Multi-Sheet Excel Export, and GIS Mapping application built for Geography Research Scholars, PhD Researchers, Social Scientists, Field Investigators, and Academic Institutions.

## Zero-Cost Open-Source Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v3, Lucide Icons
- **Local Database:** IndexedDB via Dexie.js
- **Offline Support:** Progressive Web App (Web Manifest + Service Worker)
- **Excel Export / Import:** SheetJS (`xlsx`) — 14+ formatted sheets + linked repeating group sheets
- **Statistical Engine:** Local pure TypeScript statistical engine (with exact regularized incomplete gamma/beta p-values)
- **Charts:** Recharts
- **GIS & Mapping:** Leaflet + OpenStreetMap + RFC 7946 GeoJSON export + custom GeoJSON boundary import
- **Optional Multi-User Backend:** Self-hosted Supabase Community Edition (`docs/supabase_schema.sql`) or custom REST API

No paid APIs, no subscriptions, no mandatory cloud login, and no credit card required.

## Core Modules (15 Sections)

1. **Dashboard** — Live KPIs, sampling progress, collection timeline, status distribution, recent records, and one-click `[SYNTHETIC TEST]` demo generator.
2. **Research Projects** — Unlimited independent projects with full metadata, duplication, archive/restore, delete confirmation, and JSON export/import.
3. **Form Builder** — Visual builder for all **26 question types**, Hindi + English labels, conditional visibility logic, calculated fields (`{var}`, `COUNT_REPEAT`, `SUM_REPEAT`), repeating groups (`Household_Members`, `Livestock_Records`, `Agricultural_Records`, etc.), 12 editable built-in templates, custom validation rules, and **immutable version control with version diff comparison**.
4. **Field Data Collection** — Mobile-friendly dual layout (Section-wise OR One-Question-at-a-Time), offline IndexedDB persistence, GPS capture + manual coordinates, canvas consent signature pad, image/document attachments, live duplicate detection, and completion %.
5. **Geographical Units** — Flexible editable hierarchy (default Indian administrative + Agricultural, Population, Livestock, Physical/Watershed presets), Excel template download & import/export, GPS coordinates, and investigator assignment.
6. **Respondents** — Linked respondent directory with duplicate flags and PII anonymization preview.
7. **Sampling Management** — 8 sampling techniques, equal & PPS allocation across units, planned vs. actual chart, and methodological disclaimer.
8. **Data Management** — Filterable table (block, village, status, date), bulk approval/export, individual record inspection, reviewer workflow, sync conflict resolution UI, and immutable audit log.
9. **Data Quality** — Automatic audit detecting missing required fields, implausible outliers (e.g., age 250), duplicate respondent/household IDs, inconsistencies (e.g., No livestock with count > 0), suspicious repeats, and unusually fast submissions. Original raw answers are never modified automatically.
10. **Statistical Analysis** — Descriptive statistics, Frequency distribution, Comparative group tables, Cross-Tabulation + Chi-Square + Cramér's V, Pearson/Spearman Correlation, OLS Linear Regression, Welch's Independent T-Test, Paired T-Test, One-Way ANOVA + η², Min-Max/Z-Score Normalization & Composite Index Builder, with exact p-values and assumption warnings.
11. **GIS & Maps** — Interactive Leaflet OpenStreetMap viewer, user GeoJSON boundary layer importer, WGS84 coordinate table, QGIS/ArcGIS-ready GeoJSON & CSV export with optional PII masking.
12. **Excel Export** — Generates 14+ sheet `.xlsx` workbook (`Raw_Data`, `Cleaned_Data`, `Geographical_Information`, `Block_Wise_Summary`, `Village_Wise_Summary`, `Frequency_Distribution`, `Descriptive_Statistics`, `Cross_Tabulation`, `Statistical_Analysis`, `Charts`, `Codebook`, `Data_Quality_Report`, `Sampling_Summary`, `Investigator_Summary`) plus linked repeating group sheets.
13. **Team Management** *(Multi-User Mode)* — Role-based access control (`owner`, `assistant`, `investigator`, `reviewer`) with customizable permissions, PBKDF2-SHA256 hashed credentials, and optional self-hosted sync configuration.
14. **Backup & Restore** — Local snapshots, SHA-256 checksum verification, duplicate backup detection, single-project or full-database export, and safe merge/replace restore.
15. **Settings** — Single vs. Multi-User Mode toggle, Bilingual Hindi/English switch, date/number formats, Light/Dark theme, survey layout preference, optional local PIN lock, and IndexedDB quota indicator.

## Installation & Running Locally

```bash
npm install
npm run dev
```

## Running Automated Verification Tests

```bash
npx vitest run
```

## Production Build & Free Static Deployment

```bash
npm run build
npm run preview
```

Deploy the generated `dist/` folder for free on any static host that supports HTTPS (required for Service Worker offline caching & device GPS): GitHub Pages, Cloudflare Pages, or Netlify Free Tier.

## Optional Self-Hosted Multi-User Backend

To enable cloud sync across multiple field investigators without paying for a SaaS subscription:
1. Self-host **Supabase Community Edition** (Docker) or any PostgreSQL/PostgREST server.
2. Execute `docs/supabase_schema.sql` to create tables and strict backend **Row-Level Security (RLS)** policies.
3. In the app: **Settings → Multiple User Team Mode → Team Management → Optional Self-Hosted Sync**.
4. Local records in IndexedDB are never deleted before confirmed server acknowledgment.
