import React from 'react';
import { Activity, Play, Volume2 } from 'lucide-react';
import { MediaItem, ProbeResult } from '../types';
import { MediaLogo } from './MediaArtwork';

interface RadioViewProps {
  radios: MediaItem[];
  activeRadioId?: string;
  probeMap: Record<string, ProbeResult>;
  probing: boolean;
  onProbeRadios: () => void;
  onPlay: (radio: MediaItem) => void;
}

export const RadioView: React.FC<RadioViewProps> = ({
  radios,
  activeRadioId,
  probeMap,
  probing,
  onProbeRadios,
  onPlay,
}) => {
  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Rádios ao Vivo</h1>
          <p className="page-subtitle">
            {radios.length} estações de rádio com reprodução contínua em segundo plano
          </p>
        </div>

        <button
          type="button"
          className="btn-secondary"
          onClick={onProbeRadios}
          disabled={probing}
        >
          <Activity size={16} />
          {probing ? 'Testando estações...' : 'Verificar estações'}
        </button>
      </div>

      <div className="cards-grid">
        {radios.map((radio) => {
          const isPlaying = activeRadioId === radio.id;
          const p = probeMap[radio.url];

          return (
            <button
              key={radio.id}
              type="button"
              className="media-card"
              style={
                isPlaying
                  ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 1px var(--accent)' }
                  : undefined
              }
              onClick={() => onPlay(radio)}
            >
              <div className="media-card-thumb">
                <MediaLogo src={radio.logo} title={radio.title} icon="radio" />
                <span className="card-badge-top">
                  {isPlaying ? (
                    <span className="eq-bars">
                      <span className="eq-bar" />
                      <span className="eq-bar" />
                      <span className="eq-bar" />
                    </span>
                  ) : p ? (
                    p.ok ? `${p.latencyMs} ms` : 'Offline'
                  ) : (
                    'FM / WEB'
                  )}
                </span>
              </div>

              <div className="media-card-body">
                <h3 className="media-card-title">{radio.title}</h3>
                <div className="media-card-sub">
                  <span>{isPlaying ? 'Tocando agora' : 'Rádio ao vivo'}</span>
                  {isPlaying ? <Volume2 size={14} color="var(--accent)" /> : <Play size={13} />}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
