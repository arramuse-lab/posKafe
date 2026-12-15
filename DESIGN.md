# DESIGN.md — Omon Omon POS

## 1. Visual Direction & Domain Archetype
- **Product**: Omon Omon POS — Aplikasi Point of Sale restoran, persediaan resep perpetual, dapur real-time, dan akuntansi pembukuan berpasangan (IDR, Asia/Jakarta).
- **Archetype**: Custom warm culinary-ledger hybrid (`atelier` warmth + `ledger` financial precision).
- **Polarity**: Light-first high-readability operational workspace designed for 8-hour cashier shifts, kitchen tablets, warehouse desks, and owner mobile oversight.

## 2. Color Tokens (WCAG 2.2 AA/AAA Verified)
- `--bg-canvas`: `#FAF6EE` (Warm light cream canvas)
- `--bg-surface`: `#FFFFFF` (Crisp operational ledger/work surface)
- `--bg-subtle`: `#F2ECE0` (Secondary tinted panel, table headers, subtle groupings)
- `--bg-hover`: `#EAE2D3` (Row hover & secondary control hover)
- `--fg-primary`: `#16231C` (Deep pine-charcoal ink — >14:1 contrast on `#FAF6EE` and `#FFFFFF`)
- `--fg-secondary`: `#415249` (Muted pine ink — >7.5:1 contrast on `#FAF6EE` and `#FFFFFF`)
- `--fg-muted`: `#55665D` (Metadata, secondary labels — >5.2:1 contrast on `#FAF6EE`)
- `--accent`: `#14533D` (Omon Omon Deep Forest Green — primary brand & primary action)
- `--accent-hover`: `#0E3E2D` (Pressed/hover deep green)
- `--accent-fg`: `#FFFFFF` (>9.1:1 contrast on `#14533D`)
- `--warm`: `#B84A14` (Warm burnt orange — secondary emphasis, kitchen priority, alerts; >5.0:1 on `#FFFFFF` and >4.6:1 on `#FAF6EE`)
- `--warm-soft`: `#FCECE2` (Subtle warm orange tint background)
- `--warm-fg`: `#FFFFFF`
- `--danger`: `#A61C1C` (Error/void/shortage semantic red; >7.1:1 on `#FFFFFF`)
- `--danger-soft`: `#FDECEC`
- `--success`: `#166534` (Settled/served/balanced semantic green; >6.9:1 on `#FFFFFF`)
- `--success-soft`: `#E8F5EC`
- `--border-hairline`: `#DED5C5` (1px structural dividers & table hairlines)
- `--border-strong`: `#B8AC97` (Input borders & active container frames)

## 3. Typography & Numeric Precision
- **Display / Headings**: `'Plus Jakarta Sans', system-ui, -apple-system, sans-serif` — tight optical tracking (`-0.025em`), line-height `1.1–1.2`, `text-wrap: balance`.
- **UI Body**: `'Plus Jakarta Sans', system-ui, -apple-system, sans-serif` — `14px–16px` readable body, mobile inputs `>= 16px` to prevent iOS zoom.
- **Financial & Document Mono**: `'JetBrains Mono', ui-monospace, SFMono-Regular, monospace` — mandatory `font-variant-numeric: tabular-nums` and right-alignment (`text-right`) on all IDR currency (`Rp25.000`), quantities, document numbers, and accounting columns.

## 4. Layout, Surfaces & Spatial Rhythm
- **Anti-card-prison**: Use 1px hairline bordered ledger sheets, split operational panes (POS catalog left / cart right), and hairline KPI strips rather than stacked floating `rounded-2xl shadow-lg` cards.
- **Radii**: Concentric disciplined radii (`--radius-sm: 6px`, `--radius-md: 10px`, `--radius-lg: 14px`).
- **Touch & Mobile Reflow**: All interactive buttons and tap targets `>= 44x44 CSS px` with `>= 8px` gap. Full `100dvh` viewport shells with zero horizontal overflow from `320px` to `1920px+`.
- **Status Indicators**: Every status always pairs a clear Indonesian text label with a semantic color badge (never color alone).

## 5. Motion & Focus Discipline
- Explicit compositor-safe transitions (`background-color`, `border-color`, `color`, `opacity`, `transform`) at `140ms cubic-bezier(0.22, 1, 0.36, 1)`. Zero `transition: all`, zero `hover:scale-105`.
- Tactile button press (`active:translate-y-px`).
- Visible `:focus-visible` outline (`2px solid var(--accent)`, `2px` offset) on every focusable control.
- Full `@media (prefers-reduced-motion: reduce)` respect.

## 6. Print & Export Ergonomics
- Dedicated thermal receipt CSS (`58mm` and `80mm` print widths) with monospace tabular totals and `SALINAN` watermark on reprints.
- A4 PDF and numeric XLSX exports mirror on-screen accounting totals down to the exact rupiah.
