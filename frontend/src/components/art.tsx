/** Decorative illustrations in the MockView palette. All are aria-hidden: they carry no information. */
const N = "#0B1F3B", S = "#376A90", B = "#8FB6D9", A = "#F4C992", C = "#F8F4EC";

export function InterviewScene({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 360 240" className={className} fill="none">
      <rect x="10" y="20" width="340" height="190" rx="18" fill={N} opacity=".92" />
      <rect x="10" y="20" width="340" height="190" rx="18" stroke={B} strokeOpacity=".5" />
      {/* light cone from the brand mark */}
      <path d="M180 20 L110 210 H250 Z" fill={A} opacity=".12" />
      {/* interviewer window */}
      <rect x="34" y="44" width="130" height="92" rx="10" fill={S} />
      <circle cx="99" cy="80" r="17" fill={C} /><path d="M66 136c2-22 16-32 33-32s31 10 33 32z" fill={C} />
      <rect x="40" y="120" width="34" height="9" rx="4.5" fill={A} />
      {/* you window */}
      <rect x="196" y="44" width="130" height="92" rx="10" fill={N} stroke={B} strokeOpacity=".6" />
      <circle cx="261" cy="80" r="17" fill={B} /><path d="M228 136c2-22 16-32 33-32s31 10 33 32z" fill={B} />
      {/* spoken waveform */}
      {Array.from({ length: 27 }).map((_, i) => {
        const h = 6 + Math.abs(Math.sin(i * 0.7) * 26) + (i % 4) * 2;
        return <rect key={i} x={34 + i * 11} y={174 - h / 2} width="5" height={h} rx="2.5" fill={i < 14 ? A : B} opacity={i < 14 ? 1 : 0.7} />;
      })}
      <circle cx="180" cy="158" r="0" />
      <rect x="150" y="196" width="60" height="6" rx="3" fill={B} opacity=".5" />
    </svg>
  );
}

export function ScoreChart({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 240 160" className={className} fill="none">
      <rect x="4" y="4" width="232" height="152" rx="14" fill="#fff" stroke="#E4DCCB" />
      {[40, 70, 100, 130].map((y) => <line key={y} x1="20" x2="220" y1={y} y2={y} stroke="#EFE9DC" />)}
      <path d="M24 122 C60 110 74 96 100 90 S150 70 176 56 S206 40 218 34" stroke={S} strokeWidth="3.5" strokeLinecap="round" />
      {[[24, 122], [100, 90], [176, 56], [218, 34]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="5" fill={A} stroke={N} strokeWidth="2" />)}
      <rect x="22" y="16" width="56" height="8" rx="4" fill={N} opacity=".85" />
    </svg>
  );
}

export function KeyArt({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 240 160" className={className} fill="none">
      <rect x="4" y="4" width="232" height="152" rx="14" fill={N} />
      <circle cx="84" cy="80" r="34" fill={A} /><circle cx="84" cy="80" r="14" fill={N} />
      <rect x="112" y="72" width="96" height="16" rx="8" fill={A} />
      <rect x="170" y="88" width="12" height="20" rx="3" fill={A} /><rect x="192" y="88" width="12" height="14" rx="3" fill={A} />
      <path d="M30 30h40M170 130h40" stroke={B} strokeWidth="4" strokeLinecap="round" opacity=".6" />
    </svg>
  );
}

export function MicArt({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 240 160" className={className} fill="none">
      <rect x="4" y="4" width="232" height="152" rx="14" fill={B} opacity=".35" />
      <rect x="100" y="28" width="40" height="70" rx="20" fill={N} />
      <path d="M82 80c0 26 16 40 38 40s38-14 38-40M120 120v18M96 138h48" stroke={N} strokeWidth="6" strokeLinecap="round" />
      <path d="M48 70c-6 10-6 24 0 34M192 70c6 10 6 24 0 34M32 58c-12 18-12 42 0 60M208 58c12 18 12 42 0 60" stroke={S} strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

export function Dots({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 120 120" className={className} fill={B}>
      {Array.from({ length: 36 }).map((_, i) => <circle key={i} cx={10 + (i % 6) * 20} cy={10 + Math.floor(i / 6) * 20} r="2.5" />)}
    </svg>
  );
}

/** Settings header art: a navy key card with a gold key, over two paler cards. */
export function ApiKeyArt({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 320 200" className={className} fill="none">
      <ellipse cx="170" cy="186" rx="120" ry="10" fill={N} opacity=".08" />
      <rect x="150" y="16" width="150" height="100" rx="14" transform="rotate(12 225 66)" fill="#E9E2D4" />
      <rect x="128" y="30" width="150" height="100" rx="14" transform="rotate(6 203 80)" fill="#F3EEE4" stroke="#E2D9C7" />
      <g transform="rotate(-14 150 110)">
        <rect x="70" y="52" width="170" height="112" rx="16" fill={N} />
        <rect x="70" y="52" width="170" height="112" rx="16" fill="url(#mvKeyShine)" />
        <rect x="90" y="74" width="34" height="24" rx="5" fill={A} opacity=".9" />
        <path d="M96 86h22M107 74v24" stroke={N} strokeOpacity=".35" />
        <path d="M90 120h60M90 134h36" stroke={B} strokeWidth="5" strokeLinecap="round" opacity=".55" />
        <rect x="170" y="128" width="50" height="22" rx="6" fill={C} opacity=".9" />
      </g>
      <g>
        <circle cx="206" cy="88" r="24" fill={A} stroke={N} strokeOpacity=".15" />
        <circle cx="206" cy="88" r="9" fill={N} />
        <rect x="226" y="81" width="72" height="14" rx="7" fill={A} />
        <rect x="270" y="93" width="10" height="16" rx="3" fill={A} />
        <rect x="286" y="93" width="10" height="11" rx="3" fill={A} />
      </g>
      <defs>
        <linearGradient id="mvKeyShine" x1="70" y1="52" x2="240" y2="164">
          <stop stopColor="#fff" stopOpacity=".12" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** Home hero: a desk lamp lighting a laptop with the MockView mark, a plant and a stack of books. */
export function DeskScene({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 520 380" className={className} fill="none">
      <defs>
        <radialGradient id="mvGlow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(345 175) rotate(90) scale(165 175)">
          <stop stopColor="#F4C992" stopOpacity=".42" /><stop offset=".55" stopColor="#F4C992" stopOpacity=".1" /><stop offset="1" stopColor="#F4C992" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="mvCone" x1="360" y1="90" x2="300" y2="330" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FCE7C2" stopOpacity=".55" /><stop offset="1" stopColor="#F4C992" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="mvScreen" x1="210" y1="170" x2="370" y2="300" gradientUnits="userSpaceOnUse">
          <stop stopColor="#1F3D66" /><stop offset="1" stopColor="#0E2442" />
        </linearGradient>
        <linearGradient id="mvDesk" x1="0" y1="320" x2="0" y2="380" gradientUnits="userSpaceOnUse">
          <stop stopColor="#3A2A1E" /><stop offset="1" stopColor="#21170F" />
        </linearGradient>
      </defs>
      <rect width="520" height="380" fill="url(#mvGlow)" />
      {/* light cone */}
      <path d="M392 92 L240 330 H470 Z" fill="url(#mvCone)" />
      {/* desk */}
      <rect x="0" y="322" width="520" height="58" fill="url(#mvDesk)" />
      <rect x="0" y="320" width="520" height="4" fill="#5A4230" />
      {/* lamp */}
      <ellipse cx="470" cy="322" rx="40" ry="7" fill="#0B1F3B" />
      <path d="M470 318 L452 168 L392 92" stroke="#122A4B" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="452" cy="168" r="8" fill="#1B3558" />
      <path d="M352 56 L428 84 L404 128 L340 104 Z" fill="#12294A" />
      <path d="M340 104 L404 128" stroke="#F4C992" strokeWidth="3" strokeLinecap="round" />
      <ellipse cx="372" cy="117" rx="20" ry="6" transform="rotate(20 372 117)" fill="#FFF3DA" />
      {/* plant */}
      <path d="M118 322 h56 l-6 -52 h-44 z" fill="#E8D9C2" />
      <path d="M124 270 h44" stroke="#CDB894" strokeWidth="3" />
      <path d="M146 270 C140 230 112 214 96 196 C122 200 146 222 148 262" fill="#4E6B3A" />
      <path d="M148 268 C152 222 176 196 202 184 C190 214 170 236 152 266" fill="#5F7F45" />
      <path d="M146 268 C136 236 140 206 150 178 C160 206 158 236 150 266" fill="#6E9150" />
      <path d="M140 270 C118 252 96 252 78 246 C98 236 128 244 144 264" fill="#557540" />
      {/* books */}
      <rect x="408" y="290" width="104" height="16" rx="3" fill="#C99A5B" />
      <rect x="414" y="306" width="96" height="16" rx="3" fill="#E4C48F" />
      <rect x="402" y="274" width="98" height="16" rx="3" fill="#8A5A2E" />
      <path d="M408 282 h84M414 298 h90M420 314 h84" stroke="#fff" strokeOpacity=".25" />
      {/* laptop */}
      <path d="M196 168 h176 a10 10 0 0 1 10 10 v120 h-196 v-120 a10 10 0 0 1 10 -10 z" fill="#0B1F3B" stroke="#24456F" strokeWidth="3" />
      <rect x="198" y="180" width="172" height="112" rx="4" fill="url(#mvScreen)" />
      <path d="M168 298 h232 l-14 24 h-204 z" fill="#C8CFD9" />
      <path d="M260 304 h48" stroke="#8C96A5" strokeWidth="4" strokeLinecap="round" />
      {/* the M mark on screen */}
      <g transform="translate(284 236)">
        <path d="M-28 22 V-18 L-12 -2 L0 -18 L12 -2 L28 -18 V22 H16 V4 L4 16 H-4 L-16 4 V22 Z" fill="#F8F4EC" />
        <path d="M-6 8 h12 v8 h-12 z" fill="#8FB6D9" />
      </g>
    </svg>
  );
}

/** Resume and job description sheets, for the home page. */
export function PapersArt({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 220 150" className={className} fill="none">
      <g transform="rotate(-8 70 80)">
        <rect x="20" y="22" width="104" height="124" rx="8" fill="#fff" stroke="#E6DECF" />
        <text x="34" y="46" fontSize="13" fontWeight="700" fill="#0B1F3B" fontFamily="Inter, sans-serif">Resume</text>
        {[62, 74, 86, 98, 110, 122].map((y, i) => <rect key={y} x="34" y={y} width={i % 3 === 2 ? 50 : 76} height="5" rx="2.5" fill="#8FB6D9" opacity=".7" />)}
      </g>
      <g transform="rotate(6 160 80)">
        <rect x="110" y="30" width="96" height="112" rx="8" fill="#FFFDF9" stroke="#E6DECF" />
        <rect x="146" y="44" width="24" height="18" rx="3" fill="#F4C992" stroke="#0B1F3B" strokeOpacity=".4" />
        <text x="122" y="80" fontSize="10.5" fontWeight="700" fill="#0B1F3B" fontFamily="Inter, sans-serif">Job Description</text>
        {[92, 104, 116].map((y, i) => <rect key={y} x="122" y={y} width={i === 2 ? 44 : 70} height="5" rx="2.5" fill="#B9C6D6" />)}
      </g>
    </svg>
  );
}
