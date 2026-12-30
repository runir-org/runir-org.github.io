//! Usage: stamp TEMPLATE SITE_DIR
//!
//! Writes TEMPLATE into SITE_DIR/index.html and every SITE_DIR/*/index.html, between the
//! header markers (see lib.rs). Stops with an error, writing nothing, if any page lacks them.

use stamp::{Place, stamp};
use std::{env, fs, path::PathBuf, process};

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() != 3 {
        eprintln!("usage: stamp TEMPLATE SITE_DIR");
        process::exit(2);
    }
    if let Err(e) = run(&args[1], &args[2]) {
        eprintln!("stamp: {e}");
        process::exit(1);
    }
}

fn run(template_path: &str, site: &str) -> Result<(), String> {
    let template = fs::read_to_string(template_path).map_err(|e| format!("{template_path}: {e}"))?;

    // The front page, then each folder that has an index.html, in a fixed order.
    let mut pages: Vec<(String, PathBuf)> = vec![(String::new(), PathBuf::from(site).join("index.html"))];
    let mut dirs: Vec<String> = fs::read_dir(site)
        .map_err(|e| format!("{site}: {e}"))?
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.path().join("index.html").is_file())
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .collect();
    dirs.sort();
    for d in dirs {
        let path = PathBuf::from(site).join(&d).join("index.html");
        pages.push((d, path));
    }

    // First stamp every page in memory, so one bad page stops everything before any write.
    let mut results = Vec::new();
    for (dir, path) in &pages {
        let page = fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
        let new = stamp(&page, &template, &Place { dir }).map_err(|e| format!("{}: {e}", path.display()))?;
        results.push((path, page != new, new));
    }

    let mut changed = 0;
    for (path, differs, new) in &results {
        if *differs {
            fs::write(path, new).map_err(|e| format!("{}: {e}", path.display()))?;
            changed += 1;
        }
    }
    println!("stamp: {} pages, {} changed", results.len(), changed);
    Ok(())
}
