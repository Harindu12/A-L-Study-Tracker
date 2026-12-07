import weeklyHeroMountains from '../assets/images/weekly_hero_mountains_1796488112200.jpg';
import curriculumDawnRidge from '../assets/images/curriculum_dawn_ridge_1796532524412.jpg';
import statsTwilightPeaks from '../assets/images/stats_twilight_peaks_1796532526858.jpg';
import revisitFoggyLake from '../assets/images/revisit_foggy_lake_1796532527788.jpg';
import subjectForestCanopy from '../assets/images/subject_forest_canopy_1796532527878.jpg';
import subjectCalmWater from '../assets/images/subject_calm_water_1796532529229.jpg';
import subjectWarmStone from '../assets/images/subject_warm_stone_1796532530038.jpg';

export const ATMOSPHERIC_HEROES = {
  weeklyMountains: weeklyHeroMountains,
  curriculumDawn: curriculumDawnRidge,
  statsTwilight: statsTwilightPeaks,
  revisitLake: revisitFoggyLake,
} as const;

export interface SubjectCoverMeta {
  src: string;
  objectPosition: string;
  fallbackGradient: string;
}

const COVER_POOL: SubjectCoverMeta[] = [
  {
    src: subjectCalmWater,
    objectPosition: 'center 55%',
    fallbackGradient: 'linear-gradient(135deg, #272B2E 0%, #3E4347 55%, #1F2224 100%)',
  },
  {
    src: subjectForestCanopy,
    objectPosition: 'center 45%',
    fallbackGradient: 'linear-gradient(135deg, #252B26 0%, #3A433B 55%, #1D211E 100%)',
  },
  {
    src: subjectWarmStone,
    objectPosition: 'center 50%',
    fallbackGradient: 'linear-gradient(135deg, #2D2A26 0%, #4A443D 55%, #201E1B 100%)',
  },
  {
    src: revisitFoggyLake,
    objectPosition: 'center 58%',
    fallbackGradient: 'linear-gradient(135deg, #282D2B 0%, #434B48 55%, #1E2220 100%)',
  },
  {
    src: statsTwilightPeaks,
    objectPosition: 'center 55%',
    fallbackGradient: 'linear-gradient(135deg, #232825 0%, #3C443E 55%, #1B1E1C 100%)',
  },
  {
    src: curriculumDawnRidge,
    objectPosition: 'center 62%',
    fallbackGradient: 'linear-gradient(135deg, #292A25 0%, #45433B 55%, #1D1E1A 100%)',
  },
];

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * Deterministically maps each subject to a cohesive muted editorial cover image
 * matched to its discipline mood, falling back cleanly for custom subjects.
 */
export function getSubjectCover(subjectName: string, subjectId = ''): SubjectCoverMeta {
  const lower = (subjectName || '').toLowerCase();

  if (
    lower.includes('phys') ||
    lower.includes('ict') ||
    lower.includes('comp') ||
    lower.includes('tech') ||
    lower.includes('electron') ||
    lower.includes('astro')
  ) {
    return COVER_POOL[0]; // Calm dark water ripples
  }

  if (
    lower.includes('chem') ||
    lower.includes('bio') ||
    lower.includes('bot') ||
    lower.includes('zoo') ||
    lower.includes('agri') ||
    lower.includes('env') ||
    lower.includes('geo')
  ) {
    return COVER_POOL[1]; // Misty evergreen forest canopy
  }

  if (
    lower.includes('math') ||
    lower.includes('stat') ||
    lower.includes('econ') ||
    lower.includes('account') ||
    lower.includes('bus') ||
    lower.includes('com') ||
    lower.includes('logic') ||
    lower.includes('eng')
  ) {
    return COVER_POOL[2]; // Warm architectural stone & shadow
  }

  const key = `${subjectId}:${lower}`;
  return COVER_POOL[hashString(key) % COVER_POOL.length];
}
