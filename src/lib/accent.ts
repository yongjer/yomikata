/** Splits kana into moras: small kana join the one before; ー, っ and ん stand alone. */
export function moras(kana: string): string[] {
  return kana.match(/[^ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ][ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ]*/g) ?? [];
}

/** High (true) or low (false) for each mora, Tokyo accent. */
export function pitch(kana: string, accent: number): boolean[] {
  return moras(kana).map((_, i) => (accent === 1 ? i === 0 : i > 0 && (accent === 0 || i < accent)));
}
