# brand

The Naywee logos, the Designer and Fleet logos, the app icons and the favicon set, from the Naywee Brand Kit 1.0.2 with its file names. This is their one home: no product keeps a copy. `manifest.json` holds the SHA-256 of every file; a test checks them.

Where to take them from:

- Go app: `/ui-kit/brand/<file>` (`kit.BrandFile("favicon.svg")`, or `page.BrandFile("favicon.svg")` when the kit is served under `Page.Assets`); the shell draws the favicon links itself.
- Vite app: `@naywee/ui-kit/brand/<file>`.
- A README on GitHub: `https://raw.githubusercontent.com/nayweelabs/ui-kit/main/brand/<file>`.

## Which file

| Surface | Light ground | Dark ground |
|---|---|---|
| Naywee logo: every surface that is not a product's own | `Naywee_Lockup_Color_Light.svg` (Navy letters) | `Naywee_Lockup_Color_Dark.svg` (white letters) |
| Naywee logo, one colour only | `Naywee_Lockup_Mono_Navy.svg` | `Naywee_Lockup_Mono_White.svg` |
| Wayline symbol in a header (kanban, control-room, hubman, the CLIs) | `Wayline_Icon_Color.svg`, `Wayline_Icon_Mono_Navy.svg` | `Wayline_Icon_Color.svg`, `Wayline_Icon_Mono_White.svg` |
| Wordmark alone | `Naywee_Wordmark_Light.svg` | `Naywee_Wordmark_Dark.svg` |
| Designer's own surface | `Naywee_Designer_Lockup_Color_Light.svg`, mono `..._Mono_Navy` | `Naywee_Designer_Lockup_Color_Dark.svg`, mono `..._Mono_White` |
| Fleet's own surface | `Naywee_Fleet_Lockup_Color_Light.svg`, mono `..._Mono_Navy` | `Naywee_Fleet_Lockup_Color_Dark.svg`, mono `..._Mono_White` |
| Product symbol alone | `Naywee_<Product>_Icon_Color.svg`, `..._Icon_Mono_Navy.svg` | `Naywee_<Product>_Icon_Color.svg`, `..._Icon_Mono_White.svg` |

Follow the page theme: draw the light file under light and the dark file under dark. Every PNG has its SVG beside it; use the SVG on the web.

| Favicon set | Naywee (default) | Designer (`kit.Page.Brand = "designer"`) | Fleet (`"fleet"`) |
|---|---|---|---|
| Tab icon | `favicon.svg`, `favicon.ico` | `Naywee_Designer_Icon_Color.svg`, `Naywee_Designer_AppIcon_32.png` | `Naywee_Fleet_Icon_Color.svg`, `Naywee_Fleet_AppIcon_32.png` |
| Home screen | `apple-touch-icon.png`, `site.webmanifest` (`android-chrome-192/512.png`) | `Naywee_Designer_AppIcon_180.png` | `Naywee_Fleet_AppIcon_180.png` |
| App icon sizes | `Naywee_App_Icon_<48, 64, 128, 256, 1024>.png` and the web files below | `Naywee_Designer_AppIcon_<32…1024>.png` | `Naywee_Fleet_AppIcon_<32…1024>.png` |

A product without its own logo uses the Naywee set. The Naywee app icon at 16, 32, 180, 192 and 512 px is kept once, under its web name, because `site.webmanifest` names them:

| Naywee app icon | Web file |
|---|---|
| 16 px | `favicon-16.png` |
| 32 px | `favicon-32.png` |
| 180 px | `apple-touch-icon.png` |
| 192 px | `android-chrome-192.png` |
| 512 px | `android-chrome-512.png` |

A page drawn with the kit's shell sets `kit.Page.Brand` and never puts a favicon in `Page.Head`.

## Rules of the kit

- Smallest size: Naywee lockup 160 px wide, Wayline symbol 24 px, product lockup 190 px, product icon 28 px.
- Clear space: twice the symbol's dot around the Naywee logo; 12% of the icon's width around a product logo.
- Never recolour, stretch or redraw a logo. The Wayline gradient is artwork, not a UI colour.
- Brand colours (`--ui-brand-*` in `css/tokens.css`) are for the page frame only: header and start page. Text near a logo: on Cloud White teal `#007F6D`, violet `#6655FF`, amber `#BB5400`; on Navy Cloud White, teal `#00D6B8`, amber `#FFB980`. The kit has no violet text on Navy, so `--ui-brand-violet-text` is Cloud White there.
- Every logo image has alt text: "Naywee", "Naywee Designer", "Naywee Fleet".
