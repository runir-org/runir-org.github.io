//! runename: spell a modern name in Viking-age runes (the younger fuþark, long-branch forms).
//!
//! This is a *modern* spelling made with the habits of the runestones. It is not how a person
//! in the Viking Age would have written the name: they would have used the Old Norse form of it.
//!
//! Rules (see site/name/index.html for the sources):
//! - 16 runes only, so one rune stands for several sounds: e is written with the i-rune,
//!   g with the k-rune, d with the t-rune, p with the b-rune, o and y with the u-rune.
//! - Two identical runes next to each other are written once (Anna → ᛅᚾᛅ).
//! - Words are separated with a dot, ᛫.
//!
//! The crate has two layers:
//! 1. `spell()`: plain Rust, tested with `cargo test`.
//! 2. `alloc`, `spell_wasm`, `result_ptr`: a thin layer so JavaScript can call `spell()`
//!    when this crate is compiled to WebAssembly.

use std::sync::Mutex;

/// One rune in the result, with the letters of the name it was spelled from.
#[derive(Debug, PartialEq)]
pub struct Piece {
    pub rune: char,
    pub letters: String,
}

/// Word separator used on many stones.
pub const SEPARATOR: char = '᛫';

/// Spell `name` in long-branch runes. Letters the rules don't cover are skipped.
pub fn spell(name: &str) -> Vec<Piece> {
    let lower: Vec<char> = name.to_lowercase().chars().collect();
    let mut out: Vec<Piece> = Vec::new();
    let mut i = 0;
    while i < lower.len() {
        let c = lower[i];
        let next = lower.get(i + 1).copied();

        // Spaces and hyphens: a word separator, but never two in a row or at the start.
        if c.is_whitespace() || c == '-' {
            if !out.is_empty() && out.last().map(|p| p.rune) != Some(SEPARATOR) {
                out.push(Piece { rune: SEPARATOR, letters: String::new() });
            }
            i += 1;
            continue;
        }

        // Two-letter combinations first: "th" is one sound, þ; "ch" and "ck" are k; "sh" is s.
        let pair = next.map(|n| [c, n]);
        let (runes, used): (&[char], usize) = match pair {
            Some(['t', 'h']) => (&['ᚦ'], 2),
            Some(['c', 'h']) | Some(['c', 'k']) => (&['ᚴ'], 2),
            Some(['s', 'h']) => (&['ᛋ'], 2),
            Some(['p', 'h']) => (&['ᚠ'], 2),
            _ => (single(c, next), 1),
        };

        let letters: String = lower[i..i + used].iter().collect();
        for &r in runes {
            // Double runes are written once: add the letters to the rune already there.
            match out.last_mut() {
                Some(last) if last.rune == r => last.letters.push_str(&letters),
                _ => out.push(Piece { rune: r, letters: letters.clone() }),
            }
        }
        i += used;
    }
    // No separator at the end.
    if out.last().map(|p| p.rune) == Some(SEPARATOR) {
        out.pop();
    }
    out
}

/// The rune (or runes) for one letter. `next` is the letter after it, needed for c.
fn single(c: char, next: Option<char>) -> &'static [char] {
    match c {
        'f' => &['ᚠ'],
        'u' | 'v' | 'w' | 'o' | 'y' | 'ö' | 'ø' | 'ü' => &['ᚢ'],
        'þ' | 'ð' => &['ᚦ'],
        'å' => &['ᚬ'],
        'r' => &['ᚱ'],
        'k' | 'g' | 'q' => &['ᚴ'],
        // c sounds like s before e, i and y (Cecilia), otherwise like k (Carl).
        'c' => match next {
            Some('e') | Some('i') | Some('y') => &['ᛋ'],
            _ => &['ᚴ'],
        },
        'h' => &['ᚼ'],
        'n' => &['ᚾ'],
        'i' | 'e' | 'j' | 'é' | 'è' => &['ᛁ'],
        'a' | 'ä' | 'æ' | 'á' | 'à' => &['ᛅ'],
        's' | 'z' => &['ᛋ'],
        't' | 'd' => &['ᛏ'],
        'b' | 'p' => &['ᛒ'],
        'm' => &['ᛘ'],
        'l' => &['ᛚ'],
        'x' => &['ᚴ', 'ᛋ'],
        _ => &[], // digits, punctuation, letters the rules don't cover
    }
}

/// The result as text for JavaScript: one line per rune, "rune<TAB>letters".
pub fn spell_lines(name: &str) -> String {
    spell(name)
        .iter()
        .map(|p| format!("{}\t{}", p.rune, p.letters))
        .collect::<Vec<_>>()
        .join("\n")
}

// ---------------------------------------------------------------------------------------------
// WebAssembly layer.
//
// WebAssembly functions can only pass numbers, not strings. So JavaScript and Rust share a
// piece of memory:
// 1. JS calls `alloc(n)` to get room for n bytes, and writes the name there as UTF-8.
// 2. JS calls `spell_wasm(ptr, n)`. Rust reads the name, spells it, keeps the result in
//    RESULT and returns its length in bytes.
// 3. JS calls `result_ptr()` and reads that many bytes from memory as UTF-8.
// ---------------------------------------------------------------------------------------------

/// The last result, kept here so JavaScript can read it after `spell_wasm` returns.
/// A Mutex is the safe way to have a global that can change; in the browser there is only
/// one thread, so it is never actually contended.
static RESULT: Mutex<Vec<u8>> = Mutex::new(Vec::new());

/// Reserve `len` bytes and hand the address to JavaScript. Rust "forgets" the buffer so it is
/// not freed when this function returns; `spell_wasm` takes ownership of it again.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// Spell the UTF-8 name at `ptr` (`len` bytes, from `alloc`). Returns the result length.
///
/// # Safety
/// `ptr` must come from `alloc(len)` and hold `len` bytes written by JavaScript.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn spell_wasm(ptr: *mut u8, len: usize) -> usize {
    // Take the buffer back from JavaScript; it is freed at the end of this function.
    let bytes = unsafe { Vec::from_raw_parts(ptr, len, len) };
    let name = String::from_utf8_lossy(&bytes);
    let result = spell_lines(&name).into_bytes();
    let n = result.len();
    *RESULT.lock().unwrap() = result;
    n
}

/// Address of the last result.
#[unsafe(no_mangle)]
pub extern "C" fn result_ptr() -> *const u8 {
    RESULT.lock().unwrap().as_ptr()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn runes(name: &str) -> String {
        spell(name).iter().map(|p| p.rune).collect()
    }

    #[test]
    fn plain_names() {
        assert_eq!(runes("Johan"), "ᛁᚢᚼᛅᚾ");
        assert_eq!(runes("Peter"), "ᛒᛁᛏᛁᚱ"); // p→b, e→i, t
        assert_eq!(runes("Olga"), "ᚢᛚᚴᛅ"); // o→u, g→k
    }

    #[test]
    fn double_runes_written_once() {
        assert_eq!(runes("Anna"), "ᛅᚾᛅ");
        // d and t are the same rune, so "dt" is written once too.
        assert_eq!(runes("Brandt"), "ᛒᚱᛅᚾᛏ");
        // The letters are kept together on the one rune.
        let p = spell("Anna");
        assert_eq!(p[1].letters, "nn");
    }

    #[test]
    fn pairs_and_c() {
        assert_eq!(runes("Thor"), "ᚦᚢᚱ");
        assert_eq!(runes("Cecilia"), "ᛋᛁᛋᛁᛚᛁᛅ");
        assert_eq!(runes("Carl"), "ᚴᛅᚱᛚ");
        assert_eq!(runes("Max"), "ᛘᛅᚴᛋ");
    }

    #[test]
    fn words_and_odd_characters() {
        assert_eq!(runes("Anna Maria"), "ᛅᚾᛅ᛫ᛘᛅᚱᛁᛅ");
        assert_eq!(runes("  Eva-Lena  "), "ᛁᚢᛅ᛫ᛚᛁᚾᛅ");
        assert_eq!(runes("R2-D2!"), "ᚱ᛫ᛏ");
        assert_eq!(runes(""), "");
    }

    #[test]
    fn nordic_letters() {
        assert_eq!(runes("Åsa"), "ᚬᛋᛅ");
        assert_eq!(runes("Björn"), "ᛒᛁᚢᚱᚾ");
        assert_eq!(runes("Sæmundr"), "ᛋᛅᛘᚢᚾᛏᚱ");
    }

    #[test]
    fn lines_for_javascript() {
        assert_eq!(spell_lines("Ida"), "ᛁ\ti\nᛏ\td\nᛅ\ta");
    }

    #[test]
    fn wasm_layer_round_trip() {
        // The same steps JavaScript takes, run natively.
        let name = "Åsa".as_bytes();
        let ptr = alloc(name.len());
        unsafe { std::ptr::copy_nonoverlapping(name.as_ptr(), ptr, name.len()) };
        let n = unsafe { spell_wasm(ptr, name.len()) };
        let out = unsafe { std::slice::from_raw_parts(result_ptr(), n) };
        assert_eq!(std::str::from_utf8(out).unwrap(), "ᚬ\tå\nᛋ\ts\nᛅ\ta");
    }
}
