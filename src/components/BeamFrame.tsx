import React from 'react';

// ---------------------------------------------------------------------------
// A thin light that runs clockwise around a button's edge ("border beam").
// Used on one button per screen only: Request viewing (rentals) and, later,
// Request stay (BnBs). It turns a hidden layer instead of repainting, so it
// stays light on cheap phones, and stands still for people who turn on
// "reduce motion" on their phone.
// ---------------------------------------------------------------------------

const BEAM_CSS = `
.rk-beam-spin {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 300%;
  aspect-ratio: 1 / 1;
  transform: translate(-50%, -50%);
  pointer-events: none;
}
@media (prefers-reduced-motion: no-preference) {
  .rk-beam-spin { animation: rk-beam-turn 3.2s linear infinite; }
}
@media (prefers-reduced-motion: reduce) {
  .rk-beam-spin { display: none; }
}
@keyframes rk-beam-turn {
  to { transform: translate(-50%, -50%) rotate(360deg); }
}
`;

type BeamFrameProps = {
    /** Size, shape and the colour of the thin edge, e.g. "flex-[2] h-12 rounded-xl bg-[#3A322B]". */
    className: string;
    /** Main colour of the moving light. */
    beam: string;
    /** Bright tip of the light. */
    glow: string;
    children: React.ReactNode;
};

export const BeamFrame: React.FC<BeamFrameProps> = ({ className, beam, glow, children }) => (
    <span className={`relative flex overflow-hidden p-[2px] ${className}`}>
        <style>{BEAM_CSS}</style>
        <span
            aria-hidden="true"
            className="rk-beam-spin"
            style={{ background: `conic-gradient(from 0deg, transparent 0 70%, ${beam} 85%, ${glow} 92%, transparent 100%)` }}
        />
        <span className="relative flex w-full">{children}</span>
    </span>
);