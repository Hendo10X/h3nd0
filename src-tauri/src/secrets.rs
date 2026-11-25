use crate::fs::FsError;
use serde::Serialize;

// API keys live in the operating system's credential store (Windows Credential Manager,
// macOS Keychain, the Secret Service on Linux), never in a file h3nd0 writes.
// The webview can set, clear, or ask "is one set?". There is deliberately no command that
// returns a key: once saved, only Rust reads it, to hand it to the agent process it starts.
const SERVICE: &str = "dev.h3nd0.editor";

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Secret {
    Anthropic,
    Gemini,
}

impl Secret {
    pub fn parse(name: &str) -> Result<Self, FsError> {
        match name {
            "anthropic" => Ok(Self::Anthropic),
            "gemini" => Ok(Self::Gemini),
            _ => Err(FsError::io("Unknown key name")),
        }
    }

    fn account(self) -> &'static str {
        match self {
            Self::Anthropic => "anthropic-api-key",
            Self::Gemini => "gemini-api-key",
        }
    }

    // The variable each agent reads its key from.
    pub fn env_var(self) -> &'static str {
        match self {
            Self::Anthropic => "ANTHROPIC_API_KEY",
            Self::Gemini => "GEMINI_API_KEY",
        }
    }

    pub fn for_agent(kind: &str) -> Option<Self> {
        match kind {
            "claude" => Some(Self::Anthropic),
            "gemini" => Some(Self::Gemini),
            _ => None,
        }
    }
}

// Errors never include the key itself, so it can't leak into logs or the UI.
fn store_error(_: keyring::Error) -> FsError {
    FsError::io("The system credential store couldn't be reached")
}

fn entry(secret: Secret) -> Result<keyring::Entry, FsError> {
    keyring::Entry::new(SERVICE, secret.account()).map_err(store_error)
}

pub fn validate(value: &str) -> Result<&str, FsError> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > 512 || trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(FsError::io("That doesn't look like an API key"));
    }
    Ok(trimmed)
}

pub fn set(secret: Secret, value: &str) -> Result<(), FsError> {
    entry(secret)?.set_password(validate(value)?).map_err(store_error)
}

pub fn clear(secret: Secret) -> Result<(), FsError> {
    match entry(secret)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(err) => Err(store_error(err)),
    }
}

// Rust-only: never exposed as a command.
pub fn get(secret: Secret) -> Option<String> {
    entry(secret).ok()?.get_password().ok()
}

#[derive(Serialize)]
pub struct SecretStatus {
    anthropic: bool,
    gemini: bool,
}

pub fn status() -> SecretStatus {
    SecretStatus { anthropic: get(Secret::Anthropic).is_some(), gemini: get(Secret::Gemini).is_some() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_key_names_are_accepted() {
        assert_eq!(Secret::parse("anthropic").unwrap(), Secret::Anthropic);
        assert!(Secret::parse("../../etc").is_err());
        assert!(Secret::parse("").is_err());
    }

    #[test]
    fn each_agent_reads_its_own_variable() {
        assert_eq!(Secret::for_agent("claude").map(Secret::env_var), Some("ANTHROPIC_API_KEY"));
        assert_eq!(Secret::for_agent("gemini").map(Secret::env_var), Some("GEMINI_API_KEY"));
        assert_eq!(Secret::for_agent("other"), None);
    }

    #[test]
    fn keys_are_trimmed_and_sanity_checked() {
        assert_eq!(validate("  sk-ant-abc123  ").unwrap(), "sk-ant-abc123");
        assert!(validate("").is_err());
        assert!(validate("has a space").is_err());
        assert!(validate(&"x".repeat(600)).is_err());
    }

    #[test]
    fn errors_never_contain_the_key() {
        let err = validate("secret value with spaces").unwrap_err().to_string();
        assert!(!err.contains("secret value"));
    }
}
