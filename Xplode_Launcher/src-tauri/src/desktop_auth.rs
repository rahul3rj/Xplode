use std::process::{Command, Stdio};

#[tauri::command]
pub fn open_google_login(window: tauri::WebviewWindow, url: String) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Sign-in is unavailable from this window.".into());
    }
    let parsed = reqwest::Url::parse(&url).map_err(|_| "Invalid sign-in URL.")?;
    let is_local = matches!(parsed.host_str(), Some("localhost" | "127.0.0.1"));
    if !(parsed.scheme() == "https" || (parsed.scheme() == "http" && is_local))
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.fragment().is_some()
        || parsed.path() != "/api/auth/google/desktop/authorize"
    {
        return Err("Invalid sign-in URL.".into());
    }
    let params: Vec<_> = parsed.query_pairs().collect();
    if params.len() != 1 || params[0].0 != "state" || !valid_state(&params[0].1) {
        return Err("Invalid sign-in request.".into());
    }

    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("rundll32.exe");
        command
            .arg("url.dll,FileProtocolHandler")
            .arg(parsed.as_str());
        command
    };
    #[cfg(target_os = "linux")]
    let mut command = {
        let mut command = Command::new("xdg-open");
        command.arg(parsed.as_str());
        command
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        command.arg(parsed.as_str());
        command
    };
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Could not open your browser. Please try again.".to_string())?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

fn valid_state(value: &str) -> bool {
    value.strip_prefix("desktop_v1_").is_some_and(|suffix| {
        suffix.len() == 43
            && suffix
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
    })
}

#[cfg(test)]
mod tests {
    use super::valid_state;
    #[test]
    fn state_has_the_expected_shape() {
        assert!(valid_state(&format!("desktop_v1_{}", "a".repeat(43))));
        assert!(!valid_state("desktop_v1_invalid"));
        assert!(!valid_state(&format!("desktop_v1_{}&", "a".repeat(43))));
    }
}
