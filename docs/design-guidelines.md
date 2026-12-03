# Design Guidelines (JSystems brand)

Extracted from <https://jsystems.pl/> on 2026-12-03 with the `create-design-system` skill (Playwright CLI, headed Chrome, non-essential cookies rejected). The machine-readable source of truth is [`assets/design-tokens.json`](../assets/design-tokens.json).

## Assets

| Asset | Path | Notes |
|---|---|---|
| Homepage reference | [`assets/homepage.png`](../assets/homepage.png) | Full-page screenshot, 1474 px wide. A middle section ("Dowiedz się dlaczego warto nas wybrać") shows blank because its scroll-triggered animation does not render in full-page capture. The small floating cookie-settings and chat buttons are site widgets, not part of the design. |
| Logo (coloured) | [`assets/logo.svg`](../assets/logo.svg) | 230×72 SVG, grey `#656263` wordmark with a red `#ED1C24` accent. Identical to [`assets/brand/jsystems.svg`](../assets/brand/jsystems.svg). |
| Favicon | [`assets/favicon.png`](../assets/favicon.png) | PNG served by the site as `rel="icon"`. |
| Design tokens | [`assets/design-tokens.json`](../assets/design-tokens.json) | Colours, typography, spacing, radii, shadows, components. |

> The logo, favicon and any brand assets belong to JSystems. Verify usage rights before using or redistributing them outside this course.

## Colors

### Brand

| Token | Hex | Usage |
|---|---|---|
| `brand.primary` | `#800000` | Main brand maroon: primary buttons, active nav link ("Kontakt"), H1, links, promo bar, contact section background |
| `brand.primaryBright` | `#C00000` | End stop of brand gradients (e.g. the "HOT" badge) |
| `brand.logoRed` | `#ED1C24` | Logo accent only |
| `brand.logoGrey` | `#656263` | Logo wordmark |
| `brand.accentBlue` | `#1976D2` | Secondary CTA ("Szkolenie dedykowane dla Twojego zespołu"), gradient with `#1565C0` |
| `brand.success` | `#2E7D32` | "Termin gwarantowany" badge text, on `#E8F5E9` |
| `brand.successBright` | `#4CAF50` | Status dots and icons on dark backgrounds |
| `brand.warning` | `#EDC82B` | Rating stars and highlights |
| `brand.error` / `text.price` | `#FF7A7A` | Prices on dark backgrounds. Use it for error text on dark surfaces too. |

### Backgrounds

| Token | Value | Usage |
|---|---|---|
| `background.default` | `#FFFFFF` | Page body, header card |
| `background.light` | `#F5F5F5` | Light panels |
| `background.dark` | `#0B0F1A` | Dark content sections ("Najbliższe terminy gwarantowane") |
| `background.darkSurface` | `#111827` | Cards on dark sections |
| `background.promoBar` | `rgba(128,0,0,0.92)` | Top promo bar |
| `background.glass` | `rgba(255,255,255,0.15)` | Glass badges and rows on dark backgrounds |
| `background.successTint` | `#E8F5E9` | Success badge |
| `background.warningTint` | `#FFF8E1` | Warning badge |

### Text

| Token | Value | Usage |
|---|---|---|
| `text.primary` | `#000000` | Body and navigation on light backgrounds |
| `text.input` | `#333333` | Input text |
| `text.onDark` | `#FFFFFF` | Text on maroon and dark sections |
| `text.onDarkHeading` | `#F0F0F0` | Section headings on dark backgrounds |
| `text.onDarkMuted` | `rgba(255,255,255,0.6)` | Secondary text on dark backgrounds |

## Typography

- **Font family:** `"Poppins", "Poppins Fallback", Arial, sans-serif`
- **Source:** Google Fonts CDN, not self-hosted. Load it with `https://fonts.googleapis.com/css2?family=Poppins:ital,wght@0,400;0,500;0,700;0,800;1,400;1,700&display=swap` (or `next/font/google` in Next.js). No font files were downloaded, so nothing is stored under `assets/fonts/`. Poppins is SIL Open Font License.
- The site defines a metric-adjusted `"Poppins Fallback"` face (local Arial with `size-adjust: 108.6%`) to limit layout shift while Poppins loads.
- **Icons:** the site uses Font Awesome 6 Free (self-hosted icon font). For the app, prefer an SVG icon set such as Lucide or Font Awesome via npm.

| Weight | Value | Usage |
|---|---|---|
| Regular | 400 | Body text |
| Medium | 500 | Inputs |
| Semibold | 600 | Secondary buttons |
| Bold | 700 | Navigation, buttons, H1, H3, badges |
| Extrabold | 800 | Section headings (H2), prices |
| Black | 900 | Uppercase hero motto |

| Size token | Value | Example |
|---|---|---|
| `xxs` | 9px | "HOT" badge |
| `sm` | 14px | Inputs |
| `base` | 16px | Body |
| `md` | 18px | Navigation, card titles, badges |
| `lg` | 22px | H2 in cards, large CTA |
| `xl` | 26px | Section heading (medium) |
| `2xl` | 32px | Section heading (large) |
| `3xl` | 34px | Contact section heading |
| `4xl` | 42px | H1 |

Uppercase labels use letter spacing: badges `1.5px`, hero motto `4px`. Headings and buttons use `0.5px`.

## Spacing

The base unit is **4px**. Common values: 8, 12, 16, 20, 24, 28, 32, 40, 50 and 60px. The header uses `20px 50px`, buttons use `10–22px` vertical × `28–60px` horizontal, and large sections use `90px` vertical padding.

## Border radius

| Token | Value | Usage |
|---|---|---|
| `none` | 0 | Search submit button (square right edge joined to the input) |
| `xs` | 4px | Small badges ("HOT") |
| `sm` | 8px | Small controls |
| `md` | 12px | Inner panels |
| `lg` | 16px | Cards, course tiles |
| `xl` | 20px | Large containers, the hero card |
| `pill` | 50px | **Default for buttons, badges, inputs and the hero motto.** It is the most frequent radius on the site. |
| `circle` | 50% | Carousel arrows, avatars, icon buttons |

## Components

- **Promo bar:** full width, `rgba(128,0,0,0.92)`, white text 17px/700 with `0.5px` tracking. Phone number and email on the right with circular icon chips.
- **Header and nav:** a white rounded card (`20px` radius) over the hero image. Logo on the left, a pill search input, and nav links in Poppins 18px/700 black. The active or contact link uses `#800000`. "HOT" badge: maroon gradient, 9px, 4px radius.
- **Hero motto:** a maroon pill containing uppercase 900-weight text with a silver gradient (`#E0E0E0 → #F5F5F5`) and 4px tracking.
- **Search:** a white input with a maroon magnifier icon joined to a square maroon "Szukaj" button (16px/700, `16px 30px`).
- **Primary button:** `#800000` background, white text, 50px radius, `14px 50px`, 20px/700, maroon glow shadow `0 4px 25px rgba(128,0,0,0.3)`.
- **Secondary button:** white background, maroon text, 50px radius, `12px 35px`, 17px/600. On dark backgrounds add the shadow `0 4px 20px rgba(0,0,0,0.2)`.
- **Outline button on maroon:** transparent with a 1px white border and white text, 50px radius.
- **Accent CTA:** blue gradient `#1565C0 → #1976D2`, white 22px/800, 50px radius. Use it sparingly for a secondary path.
- **Dark section and cards:** section `#0B0F1A`, cards `#111827` with 16px radius, headings `#F0F0F0` 800 weight, prices `#FF7A7A` 800 weight.
- **Badges:** glass (`rgba(255,255,255,0.15)`, 1px `rgba(255,255,255,0.3)` border, uppercase, 1.5px tracking) on dark backgrounds. Success (`#E8F5E9` / `#2E7D32`) for confirmed status.
- **Inputs:** white, `#333` text 14px/500, pill radius, `8px 14px` padding.
- **Contact section:** maroon `#800000` with a subtle particle texture, white 34px/800 heading, large white outline button.

## Logo usage

- Use [`assets/logo.svg`](../assets/logo.svg) at its natural 230×72 ratio. The header shows it about 207px wide.
- On light backgrounds use the coloured version as is.
- On dark or maroon backgrounds the site renders it **white** using the CSS filter `filter: brightness(0) invert(1);`. No separate inverted SVG is published, so use that filter.
- Keep clear space of at least half the logo height around it. Do not recolour the red accent.

## Visual style summary

JSystems looks like a confident, premium training brand. A deep maroon (`#800000`) carries every key action and contrasts with white and near-black (`#0B0F1A`) sections. Typography is Poppins throughout, set heavy (700–900) for headings and CTAs, with uppercase, letter-spaced labels for emphasis. Shapes are soft and friendly: pill-shaped buttons, badges and inputs, and 16–20px rounded cards. Dark sections use translucent "glass" surfaces and glowing shadows, which give a modern, tech-oriented feel suited to IT and AI training.
