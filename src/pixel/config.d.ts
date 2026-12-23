/**
 * `pixelFont` in `umm-dev.config.mjs`: what a game calls its pixel faces, where they go, and any
 * drawings of its own. docs/pixel-ui.md
 */
export interface PixelFontConfig {
  /**
   * The name in front of `Small` and `Tall`: `'Toy'` gives the families `Toy Small` and `Toy Tall`,
   * in `toy-small-400.woff2`, `toy-small-800.woff2` and `toy-tall.woff2`. Default `'Pixel'`.
   */
  family?: string
  /** The folder the three files are written to, from the game root. Default `'src/ui/fonts'`. */
  out?: string
  /** Drawings laid over the kit's small face, from the game root. Default `''`: none. */
  small?: string
  /** Drawings laid over the small face's bold, which is otherwise doubled. Default `''`: none. */
  bold?: string
  /** Drawings laid over the kit's tall face. Default `''`: none. */
  tall?: string
}

/**
 * `pixelIcons` in `umm-dev.config.mjs`: where a game's icon drawings are, and where the pixels go.
 * docs/pixel-ui.md
 */
export interface PixelIconsConfig {
  /** The module that holds the drawings, from the game root. Default `'src/ui/icons.ts'`. */
  from?: string
  /**
   * What that module exports them as: SVG elements on a 24 unit grid, by name. Default
   * `'DRAWINGS'`.
   */
  export?: string
  /** The module to write, from the game root. Default `'src/ui/icons-pixel.ts'`. */
  out?: string
  /** The grids, in pixels a side, from 8 to 32. Default `[12, 16]`. */
  sizes?: number[]
  /** Icons drawn by hand, in place of what a small grid makes of the drawing. Default `''`: none. */
  hand?: string
}
