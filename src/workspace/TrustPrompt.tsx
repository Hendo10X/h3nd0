import "./trust.css";

interface TrustPromptProps {
  folder: string;
  serverName: string;
  onTrust: () => void;
  onDismiss: () => void;
}

export function TrustPrompt(props: TrustPromptProps) {
  return (
    <div class="trust" role="alertdialog" aria-labelledby="trust-title" aria-describedby="trust-body">
      <p id="trust-title" class="trust__title">Trust “{props.folder}”?</p>
      <p id="trust-body" class="trust__body">
        Language support wants to run <code>{props.serverName}</code> from this folder’s <code>node_modules</code>. A
        project can ship any program there. Only trust folders whose code you trust.
      </p>
      <div class="trust__actions">
        <button class="trust__button" onClick={() => props.onDismiss()}>
          Not now
        </button>
        <button class="trust__button trust__button--primary" onClick={() => props.onTrust()}>
          Trust folder
        </button>
      </div>
    </div>
  );
}
