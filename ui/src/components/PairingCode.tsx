/** Pairing QR + link for the phone / other PCs. Hidden until asked for, because the link is the room key. */
import React, { useState } from 'react';
import { Copy, QrCode, Smartphone } from 'lucide-react';
import { nativeSetLan, useStore } from '../state/store';
import { Button } from './primitives';

export function PairingCode({ compact = false }: { compact?: boolean }) {
  const { state, t, actions } = useStore();
  const [copied, setCopied] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const device = state.device;
  if (!device) return <div className="qr-frame is-loading" />;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(device.pairUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      actions.toast(t.copyFailed, 'error');
    }
  };
  return (
    <div className={`pairing ${compact ? 'is-compact' : ''}`}>
      {revealed && (
        <>
          <div className="qr-frame">
            <img src={device.qrDataUrl} alt={t.showPairing} />
          </div>
          <p className="hint">
            {t.fingerprint}: <span className="mono">{device.fingerprint}</span>
          </p>
        </>
      )}
      <div className="pairing-actions">
        <Button size="sm" variant={revealed ? 'ghost' : 'primary'} onClick={() => setRevealed(!revealed)}>
          <QrCode size={15} />
          {revealed ? t.hidePairing : t.showPairing}
        </Button>
        {revealed && (
          <Button size="sm" onClick={copy}>
            <Copy size={14} strokeWidth={1.75} />
            {copied ? t.copied : t.copyLink}
          </Button>
        )}
      </div>
      {!device.tunnel && device.publicOrigin.includes('127.0.0.1') && (
        <>
          <p className="hint">{nativeSetLan() ? t.lanHintButton : t.lanHint}</p>
          {nativeSetLan() && (
            <Button size="sm" variant="primary" onClick={() => nativeSetLan()?.(true)}>
              <Smartphone size={14} strokeWidth={1.9} />
              {t.lanEnable}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
