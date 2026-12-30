//! stamp: write the one shared site header (templates/header.html) into every page.
//!
//! Each page marks where its header goes:
//!
//! ```html
//! <!-- header: runes -->
//! <header class="site-header">…</header>
//! <!-- /header -->
//! ```
//!
//! Everything between the two markers is replaced. The word after `header:` names the page's
//! section (`regions`, `runes` or `about`), so its link in the header can be marked as current.
//! A page with plain `<!-- header -->` belongs to no section.
//!
//! The template has three kinds of placeholders:
//! - `{root}`: the way back to the site root: "" on the front page, "../" one folder down.
//! - `{home}`: the link for the owl and the name: "./" on the front page, "../" elsewhere.
//! - `{current:NAME}`: becomes ` aria-current="page"` on the section's own page (e.g. runes/),
//!   ` aria-current="true"` on other pages in that section, and nothing elsewhere.

pub const START: &str = "<!-- header";
pub const END: &str = "<!-- /header -->";

/// Where a page sits: `dir` is its folder under site/ ("" for the front page).
pub struct Place<'a> {
    pub dir: &'a str,
}

impl Place<'_> {
    fn root(&self) -> &'static str {
        if self.dir.is_empty() { "" } else { "../" }
    }
    fn home(&self) -> &'static str {
        if self.dir.is_empty() { "./" } else { "../" }
    }
}

/// Fill in the template for one page in `section` (empty for none).
pub fn render(template: &str, place: &Place, section: &str) -> String {
    let mut out = template.replace("{root}", place.root()).replace("{home}", place.home());
    // Every {current:NAME} in the template: marked if NAME is this page's section.
    while let Some(start) = out.find("{current:") {
        let Some(len) = out[start..].find('}') else { break };
        let name = &out[start + "{current:".len()..start + len];
        let attr = if name != section || section.is_empty() {
            ""
        } else if place.dir == section {
            r#" aria-current="page""#
        } else {
            r#" aria-current="true""#
        };
        out.replace_range(start..=start + len, attr);
    }
    out
}

/// Return `page` with the part between the markers replaced by the rendered template.
/// An error names what is missing, so the build stops instead of publishing a broken page.
pub fn stamp(page: &str, template: &str, place: &Place) -> Result<String, String> {
    let start = page.find(START).ok_or("no <!-- header --> marker")?;
    let start_close = start + page[start..].find("-->").ok_or("start marker not closed")? + 3;
    let end = page[start_close..]
        .find(END)
        .map(|i| start_close + i)
        .ok_or("no <!-- /header --> marker")?;

    // The text inside the start marker: "header" or "header: runes".
    let inner = &page[start + "<!-- ".len()..start_close - 3];
    let section = inner.split_once(':').map(|(_, s)| s.trim()).unwrap_or("");

    let mut out = String::with_capacity(page.len());
    out.push_str(&page[..start_close]);
    out.push('\n');
    out.push_str(render(template, place, section).trim_end());
    out.push('\n');
    out.push_str(&page[end..]);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    const T: &str = r#"<a href="{home}">R</a> <a href="{root}runes/"{current:runes}>Runes</a> <a href="{root}about/"{current:about}>About</a>"#;

    #[test]
    fn front_page_has_no_prefix() {
        let r = render(T, &Place { dir: "" }, "");
        assert_eq!(r, r#"<a href="./">R</a> <a href="runes/">Runes</a> <a href="about/">About</a>"#);
    }

    #[test]
    fn section_page_and_sub_page() {
        let hub = render(T, &Place { dir: "runes" }, "runes");
        assert!(hub.contains(r#"<a href="../runes/" aria-current="page">Runes</a>"#));
        assert!(hub.contains(r#"<a href="../about/">About</a>"#));
        let sub = render(T, &Place { dir: "alphabet" }, "runes");
        assert!(sub.contains(r#"<a href="../runes/" aria-current="true">Runes</a>"#));
    }

    #[test]
    fn stamps_between_markers_only() {
        let page = "<body>\n<!-- header: about -->\nOLD\n<!-- /header -->\n<main>";
        let out = stamp(page, T, &Place { dir: "about" }).unwrap();
        assert!(out.starts_with("<body>\n<!-- header: about -->\n<a href=\"../\">"));
        assert!(out.contains(r#"<a href="../about/" aria-current="page">About</a>"#));
        assert!(out.ends_with("\n<!-- /header -->\n<main>"));
        assert!(!out.contains("OLD"));
    }

    #[test]
    fn stamping_twice_changes_nothing() {
        let page = "<!-- header -->\n<!-- /header -->";
        let once = stamp(page, T, &Place { dir: "" }).unwrap();
        let twice = stamp(&once, T, &Place { dir: "" }).unwrap();
        assert_eq!(once, twice);
    }

    #[test]
    fn missing_markers_are_errors() {
        assert!(stamp("<body>", T, &Place { dir: "" }).is_err());
        assert!(stamp("<!-- header -->\n<header>", T, &Place { dir: "" }).is_err());
    }
}
