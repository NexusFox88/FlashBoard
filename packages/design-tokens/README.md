# @flashboard/design-tokens

Design tokens for FlashBoard.

Minimalist, high-precision Silicon Valley DevOps aesthetic inspired by the brand logo (blue → cyan gradient).

## Usage

```css
@import '@flashboard/design-tokens/tokens.css';
```

Or copy `tokens.css` into your project.

## Tokens

- **Brand**: Blue to cyan gradient matching the FlashBoard logo
- **Neutrals**: Cold gray scale suitable for dense dashboards
- **Typography**: Inter-based scale optimized for data density
- **Spacing**: 4px base unit
- **Radius**: Subtle 4–8px corners
- **Shadows**: Minimal, almost flat

Supports both `prefers-color-scheme: dark` and explicit `[data-theme="dark"]`.

## Philosophy

- High information density
- Strong brand accent only where needed
- Clean borders over heavy shadows
- Precise, professional, dashboard-first
