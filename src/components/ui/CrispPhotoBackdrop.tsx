import React, { useState } from 'react';
import weeklyHeroMountains from '../../assets/images/weekly_hero_mountains_1796488112200.jpg';

export interface CrispPhotoBackdropProps {
  /** Bundled local image source. Defaults to the crisp mountain ridge photo. */
  src?: string;
  /** CSS object-position crop for framing the focal ridge. */
  objectPosition?: string;
  /** Enables a subtle hover zoom when nested inside a `.group` interactive card. */
  hoverZoom?: boolean;
  /** Optional fallback CSS gradient if the image fails to load. */
  fallbackGradient?: string;
  className?: string;
}

export const CrispPhotoBackdrop: React.FC<CrispPhotoBackdropProps> = ({
  src = weeklyHeroMountains,
  objectPosition = 'center center',
  hoverZoom = false,
  fallbackGradient = 'linear-gradient(125deg, #171A17 0%, #262C27 52%, #363E38 100%)',
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      aria-hidden="true"
      className={`absolute inset-0 pointer-events-none select-none overflow-hidden bg-[#1D201B] ${className}`}
      style={{ backgroundImage: fallbackGradient }}
    >
      {!imgFailed && (
        <img
          src={src}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          style={{ objectPosition }}
          className={`w-full h-full object-cover ${
            hoverZoom
              ? 'transition-transform duration-500 ease-out group-hover:scale-[1.03]'
              : ''
          }`}
        />
      )}

      {/* Measured contrast scrims for WCAG AA white text legibility (zero blur or haze) */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#141612]/88 via-[#181B16]/58 to-[#181B16]/28" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#121410]/80 via-transparent to-[#121410]/20" />
    </div>
  );
};
