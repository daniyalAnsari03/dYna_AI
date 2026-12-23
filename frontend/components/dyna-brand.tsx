import type { CSSProperties } from "react";

const ORANGE = "#D97757";
const ORANGE_LIGHT = "#EDB29C";
const CENTER = "#F0B9A3";

const SERIF = 'Georgia, "Times New Roman", serif';

const KEY_TIMES = "0;.12;.30;.74;.90;1";
const KEY_SPLINES = "0 0 1 1;.4 0 .6 1;.4 0 .6 1;.4 0 .6 1;0 0 1 1";

const INTRO_SPLINE = ".22 1 .36 1";
const DOT_SPLINE = ".4 0 .2 1";

function Move({ attr, values, begin }: { attr: string; values: string; begin: string }) {
  return (
    <animate
      attributeName={attr}
      values={values}
      keyTimes={KEY_TIMES}
      dur="4.2s"
      repeatCount="indefinite"
      calcMode="spline"
      keySplines={KEY_SPLINES}
      begin={begin}
    />
  );
}

function Fade({ begin }: { begin: string }) {
  return (
    <animate
      attributeName="opacity"
      values="1;1;0;0;1;1"
      keyTimes={KEY_TIMES}
      dur="4.2s"
      repeatCount="indefinite"
      begin={begin}
    />
  );
}

function IntroAnimate({
  attributeName,
  from,
  to,
  begin,
  dur,
  keySplines = INTRO_SPLINE,
  linear = false,
}: {
  attributeName: string;
  from: string;
  to: string;
  begin: string;
  dur: string;
  keySplines?: string;
  linear?: boolean;
}) {
  return (
    <animate
      attributeName={attributeName}
      from={from}
      to={to}
      begin={begin}
      dur={dur}
      fill="freeze"
      calcMode={linear ? "linear" : "spline"}
      {...(linear ? {} : { keySplines })}
    />
  );
}

const SPLINE_ALL =
  ".4 0 .6 1;.4 0 .6 1;.4 0 .6 1;.4 0 .6 1;.4 0 .6 1;.4 0 .6 1;.4 0 .6 1";

export function DynaMark({
  size = 64,
  intro = false,
}: {
  size?: number;
  intro?: boolean;
}) {
  const loopDelay = intro ? 2 : 0;
  return (
    <svg
      width={size}
      height={size}
      viewBox="122 16 136 136"
      role="img"
      aria-label="dYna AI"
    >
      <g transform="translate(190 84)">
        <g>
          <animateTransform
            attributeName="transform"
            type="scale"
            values="1;1;1.22;.9;1.22;.9;1;1"
            keyTimes="0;.30;.40;.50;.60;.70;.74;1"
            dur="4.2s"
            repeatCount="indefinite"
            calcMode="spline"
            keySplines={SPLINE_ALL}
            begin={`${loopDelay}s`}
          />
          <g transform="translate(-190 -84)">
            <g>
              <animateTransform
                attributeName="transform"
                type="rotate"
                values="0 190 84;0 190 84;0 190 84;360 190 84;360 190 84;360 190 84"
                keyTimes={KEY_TIMES}
                dur="4.2s"
                repeatCount="indefinite"
                calcMode="spline"
                keySplines={KEY_SPLINES}
                begin={`${loopDelay}s`}
              />
              <line
                x1="150"
                y1="42"
                x2="190"
                y2="84"
                stroke={ORANGE}
                strokeWidth="5"
                strokeLinecap="round"
                opacity={intro ? 0 : undefined}
              >
                {intro && (
                  <IntroAnimate
                    attributeName="opacity"
                    from="0"
                    to="1"
                    begin="1.3s"
                    dur="0.6s"
                    linear
                  />
                )}
                <Move
                  attr="x1"
                  values="150;150;155.4;155.4;150;150"
                  begin={`${loopDelay}s`}
                />
                <Move
                  attr="y1"
                  values="42;42;104;104;42;42"
                  begin={`${loopDelay}s`}
                />
                <Fade begin={`${loopDelay}s`} />
              </line>
              <line
                x1="230"
                y1="42"
                x2="190"
                y2="84"
                stroke={ORANGE_LIGHT}
                strokeWidth="5"
                strokeLinecap="round"
                opacity={intro ? 0 : undefined}
              >
                {intro && (
                  <IntroAnimate
                    attributeName="opacity"
                    from="0"
                    to="1"
                    begin="1.3s"
                    dur="0.6s"
                    linear
                  />
                )}
                <Move
                  attr="x1"
                  values="230;230;224.6;224.6;230;230"
                  begin={`${loopDelay}s`}
                />
                <Move
                  attr="y1"
                  values="42;42;104;104;42;42"
                  begin={`${loopDelay}s`}
                />
                <Fade begin={`${loopDelay}s`} />
              </line>
              <line
                x1="190"
                y1="136"
                x2="190"
                y2="84"
                stroke={ORANGE}
                strokeWidth="5"
                strokeLinecap="round"
                opacity={intro ? 0 : undefined}
              >
                {intro && (
                  <IntroAnimate
                    attributeName="opacity"
                    from="0"
                    to="1"
                    begin="1.3s"
                    dur="0.6s"
                    linear
                  />
                )}
                <Move
                  attr="y1"
                  values="136;136;44;44;136;136"
                  begin={`${loopDelay}s`}
                />
                <Fade begin={`${loopDelay}s`} />
              </line>
              <circle
                cx="190"
                cy="84"
                r={intro ? 0 : 8}
                opacity={intro ? 0 : undefined}
                fill={CENTER}
              >
                {intro && (
                  <>
                    <IntroAnimate
                      attributeName="r"
                      from="0"
                      to="8"
                      begin="0s"
                      dur="0.5s"
                    />
                    <IntroAnimate
                      attributeName="opacity"
                      from="0"
                      to="1"
                      begin="0s"
                      dur="0.5s"
                    />
                  </>
                )}
                <Fade begin={`${loopDelay}s`} />
              </circle>
              <circle
                cx={intro ? 190 : 150}
                cy={intro ? 84 : 42}
                r={intro ? 8 : 12}
                opacity={intro ? 0 : undefined}
                fill={ORANGE}
              >
                {intro && (
                  <>
                    <IntroAnimate
                      attributeName="opacity"
                      from="0"
                      to="1"
                      begin="0.5s"
                      dur="0.01s"
                    />
                    <IntroAnimate
                      attributeName="cx"
                      from="190"
                      to="150"
                      begin="0.5s"
                      dur="0.9s"
                      keySplines={DOT_SPLINE}
                    />
                    <IntroAnimate
                      attributeName="cy"
                      from="84"
                      to="42"
                      begin="0.5s"
                      dur="0.9s"
                      keySplines={DOT_SPLINE}
                    />
                    <IntroAnimate
                      attributeName="r"
                      from="8"
                      to="12"
                      begin="0.5s"
                      dur="0.9s"
                      keySplines={DOT_SPLINE}
                    />
                  </>
                )}
                <Move
                  attr="cx"
                  values="150;150;155.4;155.4;150;150"
                  begin={`${loopDelay}s`}
                />
                <Move
                  attr="cy"
                  values="42;42;104;104;42;42"
                  begin={`${loopDelay}s`}
                />
              </circle>
              <circle
                cx={intro ? 190 : 230}
                cy={intro ? 84 : 42}
                r={intro ? 8 : 12}
                opacity={intro ? 0 : undefined}
                fill={ORANGE}
              >
                {intro && (
                  <>
                    <IntroAnimate
                      attributeName="opacity"
                      from="0"
                      to="1"
                      begin="0.5s"
                      dur="0.01s"
                    />
                    <IntroAnimate
                      attributeName="cx"
                      from="190"
                      to="230"
                      begin="0.5s"
                      dur="0.9s"
                      keySplines={DOT_SPLINE}
                    />
                    <IntroAnimate
                      attributeName="cy"
                      from="84"
                      to="42"
                      begin="0.5s"
                      dur="0.9s"
                      keySplines={DOT_SPLINE}
                    />
                    <IntroAnimate
                      attributeName="r"
                      from="8"
                      to="12"
                      begin="0.5s"
                      dur="0.9s"
                      keySplines={DOT_SPLINE}
                    />
                  </>
                )}
                <Move
                  attr="cx"
                  values="230;230;224.6;224.6;230;230"
                  begin={`${loopDelay}s`}
                />
                <Move
                  attr="cy"
                  values="42;42;104;104;42;42"
                  begin={`${loopDelay}s`}
                />
              </circle>
              <circle
                cx="190"
                cy={intro ? 84 : 136}
                r={intro ? 8 : 12}
                opacity={intro ? 0 : undefined}
                fill={ORANGE}
              >
                {intro && (
                  <>
                    <IntroAnimate
                      attributeName="opacity"
                      from="0"
                      to="1"
                      begin="0.5s"
                      dur="0.01s"
                    />
                    <IntroAnimate
                      attributeName="cx"
                      from="190"
                      to="190"
                      begin="0.5s"
                      dur="0.9s"
                      keySplines={DOT_SPLINE}
                    />
                    <IntroAnimate
                      attributeName="cy"
                      from="84"
                      to="136"
                      begin="0.5s"
                      dur="0.9s"
                      keySplines={DOT_SPLINE}
                    />
                    <IntroAnimate
                      attributeName="r"
                      from="8"
                      to="12"
                      begin="0.5s"
                      dur="0.9s"
                      keySplines={DOT_SPLINE}
                    />
                  </>
                )}
                <Move
                  attr="cy"
                  values="136;136;44;44;136;136"
                  begin={`${loopDelay}s`}
                />
              </circle>
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}

export function DynaWordmark({
  size = 22,
  className,
  style,
  showAI = true,
  animate = false,
  startDelay = 3.6,
}: {
  size?: number;
  className?: string;
  style?: CSSProperties;
  showAI?: boolean;
  animate?: boolean;
  startDelay?: number;
}) {
  const containerStyle: CSSProperties = {
    fontSize: size,
    fontWeight: 500,
    lineHeight: 1,
    letterSpacing: "0.04em",
    whiteSpace: "nowrap",
    ...style,
  };

  if (animate) {
    const letterStyle = (index: number): CSSProperties => ({
      display: "inline-block",
      animation: `dynaLetterIn 1000ms cubic-bezier(.22,1,.36,1) ${startDelay + index * 0.55}s`,
      animationFillMode: "both",
      willChange: "transform, opacity",
    });

    return (
      <span className={className} style={containerStyle} aria-label="dYna">
        <style>{`@keyframes dynaLetterIn { from { opacity: 0; transform: translateY(0.35em); } to { opacity: 1; transform: translateY(0); } } @media (prefers-reduced-motion: reduce) { .dyna-letter { animation: none !important; opacity: 1 !important; } }`}</style>
        <span className="dyna-letter" style={letterStyle(0)}>
          d
        </span>
        <span
          className="dyna-letter"
          style={{
            color: ORANGE,
            fontFamily: SERIF,
            fontWeight: 300,
            paddingInline: size * 0.03,
            ...letterStyle(1),
          }}
        >
          Y
        </span>
        <span className="dyna-letter" style={letterStyle(2)}>
          n
        </span>
        <span className="dyna-letter" style={letterStyle(3)}>
          a
        </span>
        {showAI && (
          <span
            style={{
              marginLeft: size * 0.22,
              fontSize: size * 0.56,
              fontFamily: SERIF,
              fontWeight: 400,
              opacity: 0.7,
            }}
          >
            <span className="dyna-letter" style={letterStyle(4)}>
              A
            </span>
            <span className="dyna-letter" style={letterStyle(5)}>
              I
            </span>
          </span>
        )}
      </span>
    );
  }

  return (
    <span
      className={className}
      style={{
        fontSize: size,
        fontWeight: 500,
        lineHeight: 1,
        letterSpacing: "0.04em",
        whiteSpace: "nowrap",
        ...style,
      }}
      aria-label="dYna"
    >
      d
      <span
        style={{
          color: ORANGE,
          fontFamily: SERIF,
          fontWeight: 300,
          paddingInline: size * 0.03,
        }}
      >
        Y
      </span>
      na
      {showAI && (
        <span
          style={{
            marginLeft: size * 0.22,
            fontSize: size * 0.56,
            fontFamily: SERIF,
            fontWeight: 400,
            opacity: 0.7,
          }}
        >
          AI
        </span>
      )}
    </span>
  );
}

export function DynaHero() {
  return (
    <div className="flex flex-col items-center gap-5">
      <DynaMark size={130} intro />
      <DynaWordmark size={60} animate startDelay={1.6} />
    </div>
  );
}
