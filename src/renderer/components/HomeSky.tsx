import { useState } from 'react';

const STAR_POSITIONS = [
  [8, 15], [19, 7], [31, 21], [46, 11], [62, 17], [74, 6],
  [87, 13], [94, 33], [11, 59], [81, 54], [32, 79], [69, 86],
] as const;

export function HomeSky() {
  const [stars] = useState(() => STAR_POSITIONS.map(([x, y]) => ({
    left: `${x}%`,
    top: `${y}%`,
    animationDelay: `-${Math.random() * 9}s`,
    animationDuration: `${5 + Math.random() * 10}s`,
  })));

  return (
    <>
      <div className="home-sky" aria-hidden="true">
        <div className="home-sky-world">
          <div className="home-sky-wallpaper" />
          <div className="home-sky-cloud home-sky-cloud--far" />
          <div className="home-sky-cloud home-sky-cloud--near" />
          {stars.map((style) => <i key={style.left} className="home-sky-star" style={style} />)}
          <div className="home-sky-island home-sky-island--left" />
          <div className="home-sky-island home-sky-island--right" />
          <div className="home-sky-island home-sky-island--lower" />
        </div>
      </div>
      <div className="home-sky-flight" aria-hidden="true">
        <div className="home-sky-plane">
          <span className="home-sky-plane-body" />
        </div>
      </div>
    </>
  );
}
