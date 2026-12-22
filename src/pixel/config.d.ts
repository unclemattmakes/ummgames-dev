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
