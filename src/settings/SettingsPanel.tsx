import { For, Show, createSignal, onMount, type JSX } from "solid-js";
import type { AvailableAgent, SecretName, SecretStatus } from "../core/settings";
import { isMac } from "../core/platform";
import { FONT_SIZE_MAX, FONT_SIZE_MIN, type Settings } from "./settings";
import "./settings.css";

interface SettingsPanelProps {
  settings: Settings;
  agents: readonly AvailableAgent[];
  secrets: SecretStatus;
  onChange: (patch: Partial<Settings>) => void;
  onSaveSecret: (name: SecretName, value: string) => Promise<boolean>;
  onClearSecret: (name: SecretName) => Promise<void>;
  onClose: () => void;
}

const STORE = isMac ? "macOS Keychain" : "Windows Credential Manager";

const KEYS: { name: SecretName; label: string; hint: string }[] = [
  { name: "anthropic", label: "Anthropic", hint: "Used by Claude Code when you're not signed in with claude /login" },
  { name: "gemini", label: "Google Gemini", hint: "Used by Gemini CLI" },
];

export function SettingsPanel(props: SettingsPanelProps) {
  let panel!: HTMLDivElement;
  const restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  onMount(() => panel.focus());
  const close = () => {
    props.onClose();
    if (restoreFocus?.isConnected) restoreFocus.focus();
  };

  return (
    <div class="settings-backdrop" onMouseDown={close}>
      <div
        ref={panel}
        class="settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            close();
          }
        }}
      >
        <header class="settings__header">
          <h2 id="settings-title" class="settings__title">
            Settings
          </h2>
          <button class="settings__icon" aria-label="Close" title="Close (Escape)" onClick={close}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
              <path d="M3 3l6 6M9 3l-6 6" />
            </svg>
          </button>
        </header>

        <section class="settings__section" aria-labelledby="settings-editor">
          <h3 id="settings-editor" class="settings__label">Editor</h3>
          <Row label="Font size" hint="Code text in the editor">
            <div class="settings__stepper">
              <button
                aria-label="Smaller"
                disabled={props.settings.editorFontSize <= FONT_SIZE_MIN}
                onClick={() => props.onChange({ editorFontSize: props.settings.editorFontSize - 1 })}
              >
                −
              </button>
              <span>{props.settings.editorFontSize}px</span>
              <button
                aria-label="Larger"
                disabled={props.settings.editorFontSize >= FONT_SIZE_MAX}
                onClick={() => props.onChange({ editorFontSize: props.settings.editorFontSize + 1 })}
              >
                +
              </button>
            </div>
          </Row>
          <Row label="Word wrap" hint="Wrap long lines instead of scrolling sideways">
            <Toggle on={props.settings.wordWrap} label="Word wrap" onToggle={(on) => props.onChange({ wordWrap: on })} />
          </Row>
          <Row label="Auto save" hint="Save files a second after you stop typing">
            <Toggle on={props.settings.autoSave === "afterDelay"} label="Auto save" onToggle={(on) => props.onChange({ autoSave: on ? "afterDelay" : "off" })} />
          </Row>
        </section>

        <Show when={props.agents.length > 1}>
          <section class="settings__section" aria-labelledby="settings-agents">
            <h3 id="settings-agents" class="settings__label">Agents</h3>
            <Row label="Default agent" hint="Picked first when you press Ctrl+I">
              <div class="settings__segmented" role="radiogroup" aria-label="Default agent">
                <For each={props.agents}>
                  {(agent) => (
                    <button
                      role="radio"
                      aria-checked={props.settings.defaultAgent === agent.kind}
                      classList={{ "settings__segment--on": props.settings.defaultAgent === agent.kind }}
                      onClick={() => props.onChange({ defaultAgent: agent.kind })}
                    >
                      {agent.name}
                    </button>
                  )}
                </For>
              </div>
            </Row>
          </section>
        </Show>

        <section class="settings__section" aria-labelledby="settings-keys">
          <h3 id="settings-keys" class="settings__label">API keys</h3>
          <p class="settings__privacy">
            Keys are stored in the {STORE}, never in a file. Once saved, h3nd0 can't show them again, even to you. Only the
            agent that needs a key receives it, when h3nd0 starts that agent.
          </p>
          <For each={KEYS}>
            {(key) => (
              <KeyRow
                label={key.label}
                hint={key.hint}
                saved={props.secrets[key.name]}
                onSave={(value) => props.onSaveSecret(key.name, value)}
                onClear={() => props.onClearSecret(key.name)}
              />
            )}
          </For>
        </section>
      </div>
    </div>
  );
}

function Row(props: { label: string; hint: string; children: JSX.Element }) {
  return (
    <div class="settings__row">
      <div class="settings__row-text">
        <span class="settings__row-label">{props.label}</span>
        <span class="settings__row-hint">{props.hint}</span>
      </div>
      {props.children}
    </div>
  );
}

function Toggle(props: { on: boolean; label: string; onToggle: (on: boolean) => void }) {
  return (
    <button
      class="settings__toggle"
      classList={{ "settings__toggle--on": props.on }}
      role="switch"
      aria-checked={props.on}
      aria-label={props.label}
      onClick={() => props.onToggle(!props.on)}
    >
      <span class="settings__toggle-knob" />
    </button>
  );
}

// The typed key lives only in this input until Save; the input is cleared right after.
function KeyRow(props: { label: string; hint: string; saved: boolean; onSave: (value: string) => Promise<boolean>; onClear: () => Promise<void> }) {
  let input!: HTMLInputElement;
  const [busy, setBusy] = createSignal(false);
  const [editing, setEditing] = createSignal(false);

  const save = async () => {
    const value = input.value;
    if (!value.trim()) return;
    setBusy(true);
    const ok = await props.onSave(value);
    setBusy(false);
    if (ok) {
      input.value = "";
      setEditing(false);
    }
  };

  return (
    <div class="settings__key">
      <div class="settings__row-text">
        <span class="settings__row-label">{props.label}</span>
        <span class="settings__row-hint">{props.hint}</span>
      </div>
      <Show
        when={!props.saved || editing()}
        fallback={
          <div class="settings__key-saved">
            <span class="settings__key-status">● Saved</span>
            <button class="settings__button" onClick={() => setEditing(true)}>
              Replace
            </button>
            <button class="settings__button settings__button--danger" disabled={busy()} onClick={() => void props.onClear()}>
              Remove
            </button>
          </div>
        }
      >
        <div class="settings__key-form">
          <input
            ref={input}
            class="settings__input"
            type="password"
            placeholder="Paste key"
            autocomplete="off"
            spellcheck={false}
            aria-label={`${props.label} API key`}
            onKeyDown={(e) => {
              if (e.key === "Enter") void save();
            }}
          />
          <button class="settings__button settings__button--primary" disabled={busy()} onClick={() => void save()}>
            Save
          </button>
        </div>
      </Show>
    </div>
  );
}
