use tauri::Manager;
use tokio::io::AsyncWriteExt;

// Only fetch fixed Steam artwork URLs; callers cannot supply arbitrary paths or hosts.
#[tauri::command]
pub async fn console_cached_artwork(app: tauri::AppHandle, game_id: String, kind: String, source_url: Option<String>, persist: Option<bool>) -> Result<Vec<u8>, String> {
    if game_id.is_empty() || game_id.len() > 12 || !game_id.bytes().all(|b| b.is_ascii_digit()) || game_id.starts_with('0') || !matches!(kind.as_str(), "hero" | "logo" | "gridlogo" | "poster" | "header") {
        return Err("Invalid artwork request".into());
    }
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("console-artwork-v1");
    let path = dir.join(format!("{game_id}-{kind}"));
    let persist = persist.unwrap_or(true);
    if persist { if let Ok(data) = tokio::fs::read(&path).await { if !data.is_empty() && data.len() <= 12_000_000 { return Ok(data); } } }
    let urls = if kind == "gridlogo" {
        let value = source_url.ok_or("Artwork is not cached")?;
        let parsed = reqwest::Url::parse(&value).map_err(|_| "Invalid logo URL")?;
        let path = parsed.path();
        let file = path.strip_prefix("/logo/").ok_or("Invalid logo URL")?;
        let stem = file.strip_suffix(".png").or_else(|| file.strip_suffix(".webp")).ok_or("Invalid logo URL")?;
        if parsed.scheme() != "https" || !matches!(parsed.host_str(), Some("cdn.steamgriddb.com" | "cdn2.steamgriddb.com")) || parsed.port().is_some() || !parsed.username().is_empty() || parsed.password().is_some() || parsed.query().is_some() || parsed.fragment().is_some() || stem.is_empty() || !stem.bytes().all(|b| b.is_ascii_hexdigit()) { return Err("Invalid logo URL".into()); }
        vec![value]
    } else if kind == "logo" { vec![format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{game_id}/logo.png")] } else if kind == "header" {
        let mut urls = Vec::new();
        let custom = match game_id.as_str() {
            "4115450" => "https://cdn2.steamgriddb.com/grid/8ea7ff4be18fe1959270b411b5e3a079.png",
            "4435490" => "https://cdn2.steamgriddb.com/grid/287f9b0ee45a7e61275206688ebc6544.jpg",
            "3357650" => "https://cdn2.steamgriddb.com/grid/96549a39db896a82c45d9a71da2d0b2c.jpg",
            _ => "",
        };
        if !custom.is_empty() { urls.push(custom.to_string()); }
        urls.push(format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{game_id}/header.jpg"));
        urls
    } else if kind == "poster" {
        let mut urls = Vec::new();
        let custom = match game_id.as_str() {
            "4115450" => "https://cdn2.steamgriddb.com/grid/c2ca23c951caaa036189141224933bb8.png",
            "4435490" => "https://cdn2.steamgriddb.com/grid/e2f7edb9b36aaae9f1fff80c0cb3d42d.png",
            "3357650" => "https://cdn2.steamgriddb.com/grid/2c655140a81f8a27d57576e3bf76fb90.png",
            "2807960" => "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/2807960/9aa0e12a58caa5b90fc3f9d4d11085a35b1a65e4/library_capsule.jpg",
            _ => "",
        };
        if !custom.is_empty() { urls.push(custom.to_string()); }
        urls.push(format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{game_id}/library_600x900.jpg"));
        urls
    } else {
        let mut urls = Vec::new();
        if game_id != "814380" { urls.push(format!("https://shared.steamstatic.com/store_item_assets/steam/apps/{game_id}/library_hero_2x.jpg")); }
        urls.push(format!("https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{game_id}/library_hero.jpg"));
        urls.push(format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{game_id}/library_hero_2x.jpg"));
        urls
    };
    let client = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(std::time::Duration::from_secs(8)).build().map_err(|e| e.to_string())?;
    for url in urls {
        let Ok(mut response) = client.get(url).send().await else { continue };
        if !response.status().is_success() || !response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).map(|v| v.starts_with("image/")).unwrap_or(false) { continue; }
        if response.content_length().is_some_and(|length| length > 12_000_000) { continue; }
        let mut bytes = Vec::new();
        loop { match response.chunk().await {
            Ok(Some(chunk)) if bytes.len() + chunk.len() <= 12_000_000 => bytes.extend_from_slice(&chunk),
            Ok(None) => break,
            _ => { bytes.clear(); break; }
        } }
        if bytes.is_empty() { continue; }
        if persist && tokio::fs::create_dir_all(&dir).await.is_ok() {
            let temp = dir.join(format!("{}.tmp", uuid::Uuid::new_v4()));
            if let Ok(mut file) = tokio::fs::File::create(&temp).await {
                if file.write_all(&bytes).await.is_ok() { let _ = file.flush().await; drop(file); let _ = tokio::fs::rename(&temp, &path).await; }
                let _ = tokio::fs::remove_file(&temp).await;
            }
        }
        return Ok(bytes);
    }
    Err("Artwork unavailable".into())
}
