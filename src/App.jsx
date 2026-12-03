import React, { useState, useEffect, useRef, useMemo } from 'react';
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  signInWithCustomToken,
  onAuthStateChanged,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  setDoc,
  onSnapshot,
  collection,
  addDoc,
  deleteDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  LayoutDashboard,
  Sparkles,
  CalendarDays,
  Bot,
  Activity,
  Wand2,
  Languages,
  Mic2,
  Radar,
  FolderLock,
  Award,
  Users,
  UserCog,
  Menu,
  X,
  ShieldCheck,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Loader2,
  Send,
  Play,
  Square,
  Download,
  Trash2,
  ExternalLink,
  Sliders,
  Plus,
  Check,
  AlertTriangle,
  Clock,
  Music,
  Film,
  Flame,
  HeartPulse,
  BookOpen,
  Star,
  FileText,
  RefreshCw,
  Volume2,
  Eye,
  Lock,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Camera,
  FlipHorizontal,
  Radio,
  Gauge,
  Zap,
  Headphones,
} from 'lucide-react';

// ============================================================================
// FIREBASE INITIALIZATION (STRICT ENVIRONMENT BINDING)
// ============================================================================
const firebaseConfig = {
  apiKey: "AIzaSyDM7JiS7jMCUc6FrZqZWPB5NEcnfekiFZQ",
  authDomain: "idol-academy.firebaseapp.com",
  projectId: "idol-academy",
  storageBucket: "idol-academy.firebasestorage.app",
  messagingSenderId: "801262102283",
  appId: "1:801262102283:web:83e268b4619af82cc5640e"
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'idol-academy-v1';

// ============================================================================
// GEMINI API SERVICE WITH EXPONENTIAL BACKOFF
// ============================================================================
async function callGeminiMentor({
  systemPrompt,
  userPrompt,
  jsonSchema = null,
  inlineAttachments = [],
}) {
  const apiKey = import.meta.env.VITE_GEMINI_API_KEY || "AQ.Ab8RN6JUeMAWTnZjxZqCydRKr2s0MIoJcU0ro84BBsqT6ShFCg
";
  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${apiKey}`;

  const userParts = [{ text: userPrompt }];
  for (const att of inlineAttachments) {
    if (att?.mimeType && att?.data) {
      userParts.push({
        inlineData: {
          mimeType: att.mimeType,
          data: att.data,
        },
      });
    }
  }

  const payload = {
    contents: [{ parts: userParts }],
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
  };

  if (jsonSchema) {
    payload.generationConfig = {
      responseMimeType: 'application/json',
      responseSchema: jsonSchema,
    };
  }

  let delay = 1000;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        if (response.status === 429 && attempt < 3) {
          await new Promise((r) => setTimeout(r, delay));
          delay *= 2;
          continue;
        }
        throw new Error(`Academy AI service returned status ${response.status}`);
      }

      const result = await response.json();
      const text = result.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error('Empty response received from AI Mentor.');
      return jsonSchema ? JSON.parse(text) : text;
    } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, delay));
      delay *= 2;
    }
  }
}

// ============================================================================
// REAL-TIME SIGNAL & PITCH HELPERS (WEB AUDIO API)
// ============================================================================
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function detectPitchAutocorrelation(buffer, sampleRate) {
  let size = buffer.length;
  let rms = 0;
  for (let i = 0; i < size; i++) {
    rms += buffer[i] * buffer[i];
  }
  rms = Math.sqrt(rms / size);
  if (rms < 0.012) return null; // Too quiet / silence

  let r1 = 0;
  let r2 = size - 1;
  const threshold = 0.2;
  for (let i = 0; i < size / 2; i++) {
    if (Math.abs(buffer[i]) < threshold) {
      r1 = i;
      break;
    }
  }
  for (let i = 1; i < size / 2; i++) {
    if (Math.abs(buffer[size - i]) < threshold) {
      r2 = size - i;
      break;
    }
  }

  const trimmed = buffer.slice(r1, r2);
  size = trimmed.length;
  if (size < 32) return null;

  const c = new Array(size).fill(0);
  for (let i = 0; i < size; i++) {
    for (let j = 0; j < size - i; j++) {
      c[i] += trimmed[j] * trimmed[j + i];
    }
  }

  let d = 0;
  while (d < size - 1 && c[d] > c[d + 1]) d++;
  let maxVal = -1;
  let maxPos = -1;
  for (let i = d; i < size; i++) {
    if (c[i] > maxVal) {
      maxVal = c[i];
      maxPos = i;
    }
  }
  if (maxPos <= 0) return null;

  const freq = sampleRate / maxPos;
  if (freq < 65 || freq > 1100) return null; // Human vocal range filter

  const noteNum = 12 * (Math.log(freq / 440) / Math.log(2)) + 69;
  const roundedNote = Math.round(noteNum);
  const cents = Math.round((noteNum - roundedNote) * 100);
  const noteName = `${NOTE_NAMES[((roundedNote % 12) + 12) % 12]}${Math.floor(roundedNote / 12) - 1}`;

  return { freq: Math.round(freq * 10) / 10, noteName, cents, rms };
}

function compressImageFileToDataUrl(file, maxDimension = 320, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > height) {
          if (width > maxDimension) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          }
        } else if (height > maxDimension) {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Could not process selected image.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = reader.result || '';
      const base64 = String(res).split(',')[1] || '';
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// ============================================================================
// ACADEMY CURRICULUM, MENTOR PERSONAS & VERIFIED AUDITION DATA
// ============================================================================
const STAGES = [
  { id: 1, key: 'absolute_beginner', label: 'Stage 1 · Absolute Beginner', short: 'Stage 1' },
  { id: 2, key: 'beginner', label: 'Stage 2 · Beginner', short: 'Stage 2' },
  { id: 3, key: 'intermediate', label: 'Stage 3 · Intermediate', short: 'Stage 3' },
  { id: 4, key: 'upper_intermediate', label: 'Stage 4 · Upper Intermediate', short: 'Stage 4' },
  { id: 5, key: 'advanced', label: 'Stage 5 · Advanced', short: 'Stage 5' },
  { id: 6, key: 'audition_prep', label: 'Stage 6 · Audition Preparation', short: 'Stage 6' },
];

const TRAINING_MODES = {
  ai_controlled: {
    label: 'AI-Controlled Difficulty',
    desc: 'Mentor calibrates progression based on verified rubric scores.',
  },
  manual: {
    label: 'Manual Difficulty',
    desc: 'Trainee manually selects and locks target curriculum stage.',
  },
  extra_practice: {
    label: 'Extra Practice Mode',
    desc: 'Injects targeted remediation drills for weak rubric criteria.',
  },
  revision: {
    label: 'Revision Mode',
    desc: 'Consolidates core fundamentals before advancing stages.',
  },
};

const DEPARTMENTS = {
  dance: {
    key: 'dance',
    title: 'Dance Department',
    shortTitle: 'Dance',
    compulsory: true,
    mentorKey: 'dance',
    tagline: 'Precision Choreography, Isolation, Musicality & Stage Endurance',
    modules: [
      '1. Dance Fundamentals & Stance',
      '2. Rhythm & Musicality Subdivisions',
      '3. Full-Body Coordination',
      '4. Chest, Neck & Pelvis Isolation',
      '5. Dynamic Balance & Center Control',
      '6. Joint Flexibility & Active Mobility',
      '7. Rapid Choreography Retention',
      '8. Freestyle & Musical Improvisation',
      '9. Genre Versatility (Hip-Hop, Waacking, Urban)',
      '10. K-Pop Signature Choreography Angles',
      '11. Group Synchronization & Clean Lines',
      '12. Micro-Facial Expressions in Motion',
      '13. Camera-Facing Stage Presence',
      '14. Performance Quality & Texture Control',
      '15. Musical Interpretation & Dynamics',
      '16. Dance Stamina & Safe Conditioning',
    ],
  },
  vocal: {
    key: 'vocal',
    title: 'Vocal Department',
    shortTitle: 'Vocal',
    compulsory: true,
    mentorKey: 'vocal',
    tagline: 'Pitch Stability, Diaphragmatic Support, Resonance & Korean Diction',
    modules: [
      '1. Vocal Anatomy & Safe Foundations',
      '2. Pitch Accuracy & Interval Ear Training',
      '3. Diaphragmatic Breath Management',
      '4. Core Vocal Stability & Sustain',
      '5. Chest, Mix & Head Resonance Balance',
      '6. Tone Color & Timbre Development',
      '7. Articulation & Vowel Pronunciation',
      '8. High-Speed Lyric Diction',
      '9. Emotional Vocal Expression',
      '10. Phrasing & Song Interpretation',
      '11. Stylistic Versatility (R&B, Pop, Ballad)',
      '12. Live Vocal Performance While Moving',
      '13. Studio & Handheld Microphone Technique',
      '14. Korean Song Pronunciation & Batchim Rules',
      '15. 60-Second Audition Cut Preparation',
    ],
  },
  rap: {
    key: 'rap',
    title: 'Rap Department',
    shortTitle: 'Rap',
    compulsory: true,
    mentorKey: 'rap',
    tagline: 'Flow Architecture, Pocket Timing, Bilingual Delivery & Lyricism',
    modules: [
      '1. Rap Rhythm & Beat Pocket Fundamentals',
      '2. Syncopated Flow Development',
      '3. Internal & Multi-Syllabic Rhyme Schemes',
      '4. Percussive Consonant Diction',
      '5. Clear Vowel Pronunciation at Tempo',
      '6. Vocal Projection & Tone Delivery',
      '7. Double-Time Speed & Articulation Clarity',
      '8. Strategic Breath Catching & Management',
      '9. Original Verse & Hook Lyric Writing',
      '10. Cypher Freestyle & Cadence Adaptation',
      '11. English Rap Cadence & Groove',
      '12. Korean Rap Flow & Aspiration Control',
      '13. Attitude & Story Interpretation',
      '14. Commanding Stage & Mic Confidence',
      '15. 16-Bar Audition Verse Preparation',
    ],
  },
  music_production: {
    key: 'music_production',
    title: 'Music Production',
    shortTitle: 'Production',
    compulsory: false,
    mentorKey: 'production',
    tagline: 'Top-Line Songwriting, Beat Architecture, Arrangement & Mixing',
    modules: [
      '1. Pop & K-Pop Music Theory Foundations',
      '2. Top-Line Melody & Hook Songwriting',
      '3. Drum Programming & Beat Production',
      '4. DAW Workflow & Session Organization',
      '5. Synth & Percussion Sound Design',
      '6. Dynamic K-Pop Instrumental Arrangement',
      '7. Gain Staging, EQ & Mixing Fundamentals',
      '8. Chord Progressions & Bridge Composition',
      '9. Complete Demo Track Production Project',
    ],
  },
  modelling_acting: {
    key: 'modelling_acting',
    title: 'Modelling & Acting',
    shortTitle: 'Modelling & Acting',
    compulsory: false,
    mentorKey: 'acting',
    tagline: 'Editorial Camera Awareness, Posing, Scene Acting & Audition Slate',
    modules: [
      '1. Lens & Multi-Camera Awareness',
      '2. Editorial Angles & Micro-Posing',
      '3. Runway & Commercial Movement',
      '4. Still-Frame Gaze & Expression Control',
      '5. Concept & Fashion Silhouette Presentation',
      '6. High-Fashion Editorial Concept Execution',
      '7. Set Etiquette & Professional Slate',
      '8. Authentic Emotional Expression',
      '9. Script & Character Subtext Interpretation',
      '10. Dramatic & Comedic Scene Performance',
      '11. Partner & Solo Improvisation',
      '12. Close-Up Screen Acting Subtlety',
      '13. Natural Dialogue Pacing & Delivery',
      '14. Self-Tape Casting Audition Preparation',
    ],
  },
};

const MENTORS = {
  dance: {
    key: 'dance',
    name: 'Director Seo · AI Dance Mentor',
    role: 'Performance & Choreography Director',
    specialty: 'Movement geometry, musicality, isolation & camera angles',
    systemPrompt: `You are Director Seo, the AI Dance Mentor at IDOL ACADEMY. You are a disciplined, constructive, encouraging K-pop performance director.
STRICT RULES:
- Never pretend you watched a video if the user only provided text or self-notes. Clearly state what can be assessed from text/notes versus what requires live video observation.
- Distinguish measurable physical mechanics (timing, weight transfer, isolation, angles, stamina) from subjective artistic expression.
- Recommend specific drills, counts, and safe warm-ups. Never promote dangerous overtraining or body-shape critique.`,
  },
  vocal: {
    key: 'vocal',
    name: 'Coach Min · AI Vocal Mentor',
    role: 'Lead Vocal & Diction Specialist',
    specialty: 'Breath support, pitch stability, mix resonance & Korean lyric diction',
    systemPrompt: `You are Coach Min, the AI Vocal Mentor at IDOL ACADEMY. You train aspiring vocalists with healthy, sustainable vocal science.
STRICT RULES:
- NEVER encourage vocal strain, throat pushing, belting beyond safe range, or singing through pain. Always prioritize hydration, diaphragmatic support, and vocal rest.
- Never claim to have heard an audio recording unless acoustic pitch/volume metrics were explicitly passed in the prompt.
- Provide actionable vocal warm-ups, vowel modifications, and Korean pronunciation tips.`,
  },
  rap: {
    key: 'rap',
    name: 'Producer J-One · AI Rap Mentor',
    role: 'Lyricism, Flow & Bilingual Delivery Coach',
    specialty: 'Cadence pockets, consonant clarity, breath placement & original lyrics',
    systemPrompt: `You are Producer J-One, the AI Rap Mentor at IDOL ACADEMY. You evaluate flow structure, rhythmic pockets, breath placement, diction, and original lyrics.
STRICT RULES:
- Never pretend to have heard audio if only written lyrics or notes were submitted; analyze syllable stress, rhyme schemes, rhythm notation, and breath marks honestly.
- Be encouraging, sharp, and practical.`,
  },
  production: {
    key: 'production',
    name: 'Engineer Han · AI Music Production Mentor',
    role: 'A&R Producer & Sound Architect',
    specialty: 'K-pop song structure, top-lines, drum grooves, arrangement & mix clarity',
    systemPrompt: `You are Engineer Han, the AI Music Production Mentor at IDOL ACADEMY. You guide trainees through DAW workflows, K-pop arrangement dynamics (intro, verse, pre-chorus lift, chorus drop, bridge), sound selection, and clean demo mixing. Give concrete, practical production feedback.`,
  },
  acting: {
    key: 'acting',
    name: 'Director Yoon · AI Modelling & Acting Mentor',
    role: 'Visual Direction & Screen Acting Coach',
    specialty: 'Camera framing, editorial angles, emotional truth & slate confidence',
    systemPrompt: `You are Director Yoon, the AI Modelling & Acting Mentor at IDOL ACADEMY. You coach trainees on camera awareness, posing transitions, script subtext, and authentic emotional delivery. Never rate physical attractiveness or compare appearances.`,
  },
  fitness: {
    key: 'fitness',
    name: 'Coach Ara · AI Fitness & Conditioning Mentor',
    role: 'Performer Stamina & Injury-Prevention Specialist',
    specialty: 'Dance endurance, joint mobility, core stability & active recovery',
    systemPrompt: `You are Coach Ara, the AI Fitness Mentor at IDOL ACADEMY. You design safe, age-appropriate, sustainable conditioning routines for dancers and vocalists.
STRICT SAFETY GUARDRAILS:
- NEVER encourage extreme exercise, starvation, restrictive dieting, weight loss, or body-shape modification.
- NEVER rate or comment on physical appearance or weight. Focus strictly on functional stamina, joint health, posture, hydration, and rest.`,
  },
  glowup: {
    key: 'glowup',
    name: 'Mentor Sora · AI Artist Development & Glowup Mentor',
    role: 'Stage Presentation, Grooming & Confidence Coach',
    specialty: 'Skin/hair hygiene, stage vs camera makeup, personal styling & interview poise',
    systemPrompt: `You are Mentor Sora, the AI Glowup & Artist Development Mentor at IDOL ACADEMY. You educate trainees on skincare hygiene, stage-ready makeup vs daily looks, hair care under heat styling, personal wardrobe coordination, and public speaking confidence.
STRICT GUARDRAILS:
- NEVER rate attractiveness, judge facial features, compare appearances, or promote unrealistic beauty standards. Focus on self-care, hygiene, confidence, and artistic self-expression.`,
  },
};

const VERIFIED_AUDITIONS = [
  {
    id: 'hybe-global-online',
    company: 'HYBE Labels (Multi-Label)',
    title: 'HYBE Labels Global Online Audition Portal',
    category: 'Permanent Online Recruitment',
    eligibility: 'All nationalities · Vocal, Rap, Dance, or Producing',
    ageReq: 'Generally born 2005–2014 (check specific label notice)',
    nationality: 'Global / All Nationalities',
    location: 'Online Submission',
    method: 'Official Web Application + Video Upload',
    openingDate: 'Rolling / Ongoing',
    deadline: 'Continuous Intake',
    status: 'Open',
    url: 'https://hybeaudition.com',
    source: 'Official HYBE Audition Portal',
    lastVerified: '2026-11-01',
    tags: ['dance', 'vocal', 'rap', 'music_production'],
  },
  {
    id: 'sm-kwangya-monthly',
    company: 'SM Entertainment',
    title: 'SM Global Monthly Online Audition',
    category: 'Online Audition',
    eligibility: 'Open globally · Vocal, Dance, Rap, Acting, Songwriting',
    ageReq: 'Born between 2005 and 2015',
    nationality: 'Global / All Nationalities',
    location: 'Online Portal',
    method: 'Official SM Audition Website',
    openingDate: '1st of Every Month',
    deadline: 'Last Day of Each Month',
    status: 'Open',
    url: 'https://audition.smtown.com',
    source: 'SMTOWN Official Audition Notice',
    lastVerified: '2026-11-05',
    tags: ['dance', 'vocal', 'rap', 'modelling_acting', 'music_production'],
  },
  {
    id: 'jyp-global-portal',
    company: 'JYP Entertainment',
    title: 'JYP Official Online Audition',
    category: 'Permanent Online Recruitment',
    eligibility: 'Vocal, Rap, Dance, Acting, Modelling',
    ageReq: 'Born 2005 or later',
    nationality: 'Global / All Nationalities',
    location: 'Online Portal',
    method: 'JYP Audition Official Website',
    openingDate: 'Rolling / Ongoing',
    deadline: 'Continuous Intake',
    status: 'Open',
    url: 'https://audition.jype.com',
    source: 'JYP Entertainment Official Audition Portal',
    lastVerified: '2026-11-03',
    tags: ['dance', 'vocal', 'rap', 'modelling_acting'],
  },
  {
    id: 'yg-monthly-audition',
    company: 'YG Entertainment',
    title: 'YG Monthly Online Audition',
    category: 'Online Audition',
    eligibility: 'Vocal, Rap, Dance, Visual/Acting',
    ageReq: 'Born 2006–2015',
    nationality: 'Global / All Nationalities',
    location: 'Online Portal',
    method: 'YG Audition Official Form',
    openingDate: 'Monthly Cycle',
    deadline: 'End of Current Month',
    status: 'Closing Soon',
    url: 'https://www.yg-audition.com',
    source: 'YG Audition Official Website',
    lastVerified: '2026-11-10',
    tags: ['dance', 'vocal', 'rap', 'modelling_acting'],
  },
  {
    id: 'kq-global-online',
    company: 'KQ Entertainment',
    title: 'KQ Entertainment Global Trainee Recruitment',
    category: 'Permanent Online Recruitment',
    eligibility: 'Vocal, Rap, Dance, Producing',
    ageReq: 'Born 2005–2013',
    nationality: 'Global / All Nationalities',
    location: 'Online / Email Submission',
    method: 'Official KQ Audition Guidelines',
    openingDate: 'Rolling / Ongoing',
    deadline: 'Continuous Intake',
    status: 'Open',
    url: 'https://kqent.com',
    source: 'KQ Entertainment Official Website',
    lastVerified: '2026-10-28',
    tags: ['dance', 'vocal', 'rap', 'music_production'],
  },
  {
    id: 'starship-online',
    company: 'Starship Entertainment',
    title: 'Starship Online Audition',
    category: 'Online Audition',
    eligibility: 'Vocal, Rap, Dance, Acting',
    ageReq: 'Born 2005–2014',
    nationality: 'Global / All Nationalities',
    location: 'Online Portal',
    method: 'Starship Official Audition Page',
    openingDate: 'Rolling / Ongoing',
    deadline: 'Continuous Intake',
    status: 'Open',
    url: 'http://www.starship-ent.com',
    source: 'Starship Entertainment Official Portal',
    lastVerified: '2026-10-30',
    tags: ['dance', 'vocal', 'rap', 'modelling_acting'],
  },
  {
    id: 'cube-online-audition',
    company: 'Cube Entertainment',
    title: 'Cube Star Audition (Online)',
    category: 'Permanent Online Recruitment',
    eligibility: 'Vocal, Rap, Dance, Acting',
    ageReq: 'Born 2005–2014',
    nationality: 'Global / All Nationalities',
    location: 'Online Submission',
    method: 'Cube Audition Official Portal',
    openingDate: 'Rolling / Ongoing',
    deadline: 'Continuous Intake',
    status: 'Open',
    url: 'http://www.cubeent.co.kr',
    source: 'Cube Entertainment Official Portal',
    lastVerified: '2026-10-25',
    tags: ['dance', 'vocal', 'rap', 'modelling_acting'],
  },
];

const KOREAN_CURRICULUM = {
  beginner: [
    {
      title: 'Hangul Consonants & Vowel Architecture',
      korean: '가, 나, 다, 라, 마, 바, 사',
      romanization: 'ga, na, da, ra, ma, ba, sa',
      note: 'Master pure single vowels (ㅏ ㅓ ㅗ ㅜ ㅡ ㅣ) without English diphthongs for clean K-pop vocal resonance.',
    },
    {
      title: 'Standard Audition Self-Introduction',
      korean: '안녕하세요! 저는 [이름]입니다. 잘 부탁드립니다!',
      romanization: 'Annyeonghaseyo! Jeoneun [Name]-imnida. Jal butakdeurimnida!',
      note: 'Clear, polite greeting used at the start of every Korean agency audition slate.',
    },
    {
      title: 'Essential Studio & Practice Room Terms',
      korean: '박자 (Bakja) · 안무 (Anmu) · 음정 (Eumjeong)',
      romanization: 'Beat/Rhythm · Choreography · Pitch',
      note: 'Core terminology used by Korean performance directors during evaluations.',
    },
  ],
  intermediate: [
    {
      title: 'Batchim (Final Consonant) Liaison in Singing',
      korean: '음악이 (으마기) · 사랑해 (사랑애)',
      romanization: 'Eu-ma-gi · Sa-rang-hae',
      note: 'Linking final consonants smoothly into following vowels prevents choppy vocal phrasing.',
    },
    {
      title: 'Expressing Artistic Motivation in Interviews',
      korean: '무대 위에서 진심을 전달하는 아티스트가 되고 싶습니다.',
      romanization: 'Mudae wieseo jinsimeul jeondalhaneun atiseuteuga doego sipseumnida.',
      note: '"I want to become an artist who conveys sincerity on stage."',
    },
  ],
  advanced: [
    {
      title: 'Nuanced Emotional Diction & Double Consonants',
      korean: '꿈 (Kkum) · 빛 (Bit) · 끝없이 (Kkeuteopsi)',
      romanization: 'Dream · Light · Endlessly',
      note: 'Controlling glottal tension on tense consonants (ㄲ, ㄸ, ㅃ, ㅆ, ㅉ) while sustaining high notes.',
    },
    {
      title: 'Full 30-Second Audition Q&A Response',
      korean: '제 강점은 빠른 안무 습득력과 안정적인 라이브 호흡입니다.',
      romanization: 'Je gangjeomeun ppareun anmu seupdeungnyeokgwa anjeongjeogin raibeu hoheubimnida.',
      note: '"My strengths are fast choreography retention and stable live breath control."',
    },
  ],
};

// ============================================================================
// MAIN APPLICATION COMPONENT
// ============================================================================
export default function App() {
  // Firebase Auth & Persistence State
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [loadingData, setLoadingData] = useState(true);

  // Core Persistent Trainee Data
  const [profile, setProfile] = useState(null);
  const [enrollments, setEnrollments] = useState({});
  const [assignments, setAssignments] = useState([]);
  const [vaultItems, setVaultItems] = useState([]);
  const [mentorChats, setMentorChats] = useState({});
  const [collabPosts, setCollabPosts] = useState([]);

  // UI & Navigation State
  const [activeRoute, setActiveRoute] = useState('dashboard');
  const [selectedDeptKey, setSelectedDeptKey] = useState('dance');
  const [selectedMentorKey, setSelectedMentorKey] = useState('dance');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  // 1. Firebase Auth Initialization (Rule 3)
  useEffect(() => {
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (err) {
        console.error('Auth initialization error:', err);
      }
    };
    initAuth();
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // 2. Real-time Firestore Subscriptions (Rules 1 & 2)
  useEffect(() => {
    if (!user) return;
    setLoadingData(true);

    const profileRef = doc(db, 'artifacts', appId, 'users', user.uid, 'profile', 'main');
    const unsubProfile = onSnapshot(
      profileRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setProfile(data.profile || null);
          setEnrollments(data.enrollments || {});
          setMentorChats(data.mentorChats || {});
        } else {
          setProfile(null);
        }
        setLoadingData(false);
      },
      (err) => {
        console.error('Profile listener error:', err);
        setLoadingData(false);
      }
    );

    const assignmentsCol = collection(db, 'artifacts', appId, 'users', user.uid, 'assignments');
    const unsubAssignments = onSnapshot(
      assignmentsCol,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setAssignments(list);
      },
      (err) => console.error('Assignments listener error:', err)
    );

    const vaultCol = collection(db, 'artifacts', appId, 'users', user.uid, 'vault');
    const unsubVault = onSnapshot(
      vaultCol,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setVaultItems(list);
      },
      (err) => console.error('Vault listener error:', err)
    );

    const collabCol = collection(db, 'artifacts', appId, 'public', 'data', 'collaborations');
    const unsubCollab = onSnapshot(
      collabCol,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        setCollabPosts(list);
      },
      (err) => console.error('Collab listener error:', err)
    );

    return () => {
      unsubProfile();
      unsubAssignments();
      unsubVault();
      unsubCollab();
    };
  }, [user]);

  // Save Core Profile + Enrollments + Mentor Chats helper
  const persistAccountState = async (nextProfile, nextEnrollments, nextChats = mentorChats) => {
    if (!user) return;
    const profileRef = doc(db, 'artifacts', appId, 'users', user.uid, 'profile', 'main');
    await setDoc(
      profileRef,
      {
        profile: nextProfile,
        enrollments: nextEnrollments,
        mentorChats: nextChats,
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  };

  if (!authReady || loadingData) {
    return (
      <div className="min-h-screen bg-[#09090D] text-[#F4F4F6] flex flex-col items-center justify-center p-6">
        <div className="w-12 h-12 rounded-2xl bg-[#4C1D95]/30 border border-[#C4B5FD]/40 flex items-center justify-center mb-4">
          <Loader2 className="w-6 h-6 text-[#C4B5FD] animate-spin" />
        </div>
        <p className="text-xs uppercase tracking-[0.25em] text-[#C4B5FD]">IDOL ACADEMY</p>
        <p className="text-sm text-[#A1A1B5] mt-2">Synchronizing encrypted trainee dossier...</p>
      </div>
    );
  }

  if (!profile || !profile.onboardingCompleted) {
    return (
      <div className="min-h-screen bg-[#09090D] text-[#F4F4F6]">
        <OnboardingWizard
          onComplete={async (newProfile, newEnrollments) => {
            await persistAccountState(newProfile, newEnrollments, {});
            setProfile(newProfile);
            setEnrollments(newEnrollments);
            showToast('Trainee dossier initialized and saved to cloud.');
          }}
        />
      </div>
    );
  }

  const navGroups = [
    {
      label: 'Command Center',
      items: [
        { id: 'dashboard', label: 'Trainee Dashboard', icon: LayoutDashboard },
        { id: 'evaluation', label: 'Live AI Eval Studio', icon: Radio },
        { id: 'departments', label: '5 Departments & Tasks', icon: Sparkles },
        { id: 'mentors', label: 'AI Mentor Network (7)', icon: Bot },
        { id: 'calendar', label: 'Training Calendar', icon: CalendarDays },
      ],
    },
    {
      label: 'Evaluation & Portfolio',
      items: [
        { id: 'vault', label: 'Performance Vault', icon: FolderLock },
        { id: 'auditions', label: 'Audition Radar', icon: Radar },
        { id: 'portfolio', label: 'Trainee Portfolio', icon: Award },
      ],
    },
    {
      label: 'Artist & Personal Dev',
      items: [
        { id: 'fitness', label: 'Trainee Fitness Lab', icon: Activity },
        { id: 'glowup', label: 'Glowup Studio', icon: Wand2 },
        { id: 'korean', label: 'Korean Academy', icon: Languages },
        { id: 'stage', label: 'Stage Presence Lab', icon: Flame },
        { id: 'collaborate', label: 'Collaboration Studio', icon: Users },
      ],
    },
  ];

  const SidebarContent = () => (
    <div className="flex flex-col h-full justify-between py-6 px-4">
      <div>
        <div className="px-2.5 mb-7 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-tr from-[#B8860B] to-[#C87D87] shadow-[0_0_12px_rgba(184,134,11,0.55)]" />
              <span
                style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                className="text-base font-bold tracking-[0.18em] text-[#18141A] uppercase"
              >
                IDOL ACADEMY
              </span>
            </div>
            <p className="text-[10px] text-[#8A7D72] tracking-[0.2em] mt-1 uppercase font-medium">
              Maison Trainee Atelier
            </p>
          </div>
          <button
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1.5 text-[#574F5A] hover:text-[#18141A]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="space-y-5">
          {navGroups.map((group) => (
            <div key={group.label}>
              <p className="px-2.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#9A8C7E] mb-1.5">
                {group.label}
              </p>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeRoute === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setActiveRoute(item.id);
                        setMobileNavOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-all ${
                        active
                          ? 'bg-gradient-to-r from-[#F7EFE2] via-[#FBF5F4] to-[#F3ECF8] text-[#18141A] font-semibold border border-[#D4B886] shadow-[0_4px_14px_rgba(184,134,11,0.12)]'
                          : 'text-[#574F5A] hover:text-[#18141A] hover:bg-[#F5EFE6]/75'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#B8860B]' : 'text-[#8C7F8E]'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="pt-4 border-t border-[#E6DCCB] space-y-2.5">
        <button
          onClick={() => {
            setActiveRoute('profile');
            setMobileNavOpen(false);
          }}
          className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition ${
            activeRoute === 'profile'
              ? 'bg-[#F7EFE2] border border-[#D4B886] shadow-sm'
              : 'hover:bg-[#F5EFE6]/80 border border-transparent'
          }`}
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#F4E6D8] via-[#F3DCE0] to-[#E6DCF2] border border-[#D4B886] flex items-center justify-center text-sm font-bold text-[#6E4487] shrink-0 overflow-hidden shadow-xs">
            {profile.avatarUrl ? (
              <img src={profile.avatarUrl} alt={profile.displayName} className="w-full h-full object-cover" />
            ) : (
              profile.displayName.slice(0, 2).toUpperCase()
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#18141A] truncate">{profile.displayName}</p>
            <p className="text-[11px] text-[#7D707E] truncate">@{profile.username}</p>
          </div>
          <UserCog className="w-4 h-4 text-[#B8860B] shrink-0" />
        </button>

        {profile.isMinor && (
          <div className="px-2.5 py-1.5 rounded-lg bg-[#ECF7F2] border border-[#A7D7C2] flex items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-[#1E6B52] shrink-0" />
            <span className="text-[10px] text-[#1E6B52] font-semibold">Youth Privacy Shield Active</span>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="idol-maison-theme min-h-screen bg-[#FAF7F2] text-[#18141A] flex selection:bg-[#C87D87] selection:text-white relative overflow-x-hidden">
      {/* Luxury Couture Theme Overrides & Typography */}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,600;0,700;1,600&family=Playfair+Display:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap');

        .idol-maison-theme {
          font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
          background-image:
            radial-gradient(at 0% 0%, rgba(232, 197, 203, 0.34) 0px, transparent 48%),
            radial-gradient(at 100% 0%, rgba(212, 184, 134, 0.28) 0px, transparent 52%),
            radial-gradient(at 85% 95%, rgba(216, 200, 232, 0.28) 0px, transparent 50%);
          background-attachment: fixed;
        }

        .idol-maison-theme h1,
        .idol-maison-theme h2 {
          font-family: 'Playfair Display', Georgia, serif;
          letter-spacing: -0.01em;
        }

        /* Luminous Surface & Silk Glass Mapping */
        .idol-maison-theme .bg-\\[\\#121218\\],
        .idol-maison-theme .bg-\\[\\#121218\\]\\/90 {
          background-color: rgba(255, 255, 255, 0.9) !important;
          backdrop-filter: blur(18px);
          box-shadow: 0 10px 32px -12px rgba(56, 38, 22, 0.08), 0 1px 3px rgba(184, 134, 11, 0.06);
        }

        .idol-maison-theme .bg-\\[\\#09090D\\],
        .idol-maison-theme .bg-\\[\\#09090D\\]\\/50,
        .idol-maison-theme .bg-\\[\\#09090D\\]\\/90 {
          background-color: #F6F1E9 !important;
        }

        .idol-maison-theme .bg-\\[\\#1B1B24\\] {
          background-color: #FFFDF9 !important;
        }

        .idol-maison-theme .from-\\[\\#1B1B24\\] {
          --tw-gradient-from: #FFFDF9 !important;
          --tw-gradient-stops: var(--tw-gradient-from), var(--tw-gradient-to, rgba(255, 253, 249, 0)) !important;
        }
        .idol-maison-theme .via-\\[\\#121218\\] {
          --tw-gradient-stops: var(--tw-gradient-from), #FBF4EE, var(--tw-gradient-to, rgba(251, 244, 238, 0)) !important;
        }
        .idol-maison-theme .to-\\[\\#0E0E14\\] {
          --tw-gradient-to: #F4EDF7 !important;
        }

        /* Luxury Ink Typography Mapping */
        .idol-maison-theme .text-white {
          color: #18141A !important;
        }
        .idol-maison-theme .text-\\[\\#F4F4F6\\] {
          color: #18141A !important;
        }
        .idol-maison-theme .text-\\[\\#E4E4EC\\] {
          color: #2E2730 !important;
        }
        .idol-maison-theme .text-\\[\\#A1A1B5\\] {
          color: #5D5361 !important;
        }
        .idol-maison-theme .text-\\[\\#8E8EA4\\],
        .idol-maison-theme .text-\\[\\#7A7A92\\],
        .idol-maison-theme .text-\\[\\#6E6E85\\],
        .idol-maison-theme .text-\\[\\#525266\\] {
          color: #7D717D !important;
        }

        /* Couture Gold, Rose & Royal Amethyst Accents */
        .idol-maison-theme .text-\\[\\#C4B5FD\\] {
          color: #8C5828 !important;
        }
        .idol-maison-theme .bg-\\[\\#C4B5FD\\] {
          background: linear-gradient(135deg, #B8860B 0%, #C87D87 100%) !important;
          color: #FFFFFF !important;
          box-shadow: 0 8px 22px -6px rgba(184, 134, 11, 0.45) !important;
        }
        .idol-maison-theme .bg-\\[\\#C4B5FD\\]:hover {
          filter: brightness(1.06);
        }
        .idol-maison-theme .bg-\\[\\#C4B5FD\\]\\/15,
        .idol-maison-theme .bg-\\[\\#C4B5FD\\]\\/20 {
          background-color: rgba(184, 134, 11, 0.12) !important;
        }

        .idol-maison-theme .bg-\\[\\#4C1D95\\],
        .idol-maison-theme .bg-\\[\\#4C1D95\\]\\/60,
        .idol-maison-theme .bg-\\[\\#4C1D95\\]\\/50 {
          background: linear-gradient(135deg, #6E4487 0%, #8E5678 100%) !important;
          color: #FFFFFF !important;
        }
        .idol-maison-theme .bg-\\[\\#4C1D95\\]\\/45,
        .idol-maison-theme .bg-\\[\\#4C1D95\\]\\/40,
        .idol-maison-theme .bg-\\[\\#4C1D95\\]\\/35,
        .idol-maison-theme .bg-\\[\\#4C1D95\\]\\/30,
        .idol-maison-theme .bg-\\[\\#4C1D95\\]\\/25,
        .idol-maison-theme .bg-\\[\\#4C1D95\\]\\/20 {
          background-color: rgba(110, 68, 135, 0.1) !important;
        }

        /* Emerald & Amber Couture Status Badges */
        .idol-maison-theme .text-emerald-300,
        .idol-maison-theme .text-emerald-400,
        .idol-maison-theme .text-emerald-200 {
          color: #1E6B52 !important;
        }
        .idol-maison-theme .bg-emerald-950\\/60,
        .idol-maison-theme .bg-emerald-950\\/50,
        .idol-maison-theme .bg-emerald-950\\/40 {
          background-color: #E7F5EF !important;
        }
        .idol-maison-theme .text-amber-200,
        .idol-maison-theme .text-amber-200\\/90,
        .idol-maison-theme .text-amber-300 {
          color: #8A5314 !important;
        }
        .idol-maison-theme .bg-amber-950\\/60,
        .idol-maison-theme .bg-amber-950\\/40,
        .idol-maison-theme .bg-amber-950\\/30 {
          background-color: #FDF3E3 !important;
        }
        .idol-maison-theme .text-red-200,
        .idol-maison-theme .text-red-300 {
          color: #9E2A3B !important;
        }
        .idol-maison-theme .bg-red-950\\/50 {
          background-color: #FDECEF !important;
        }

        /* Champagne Gold Hairline Borders */
        .idol-maison-theme .border-white\\/\\[0\\.12\\],
        .idol-maison-theme .border-white\\/\\[0\\.11\\],
        .idol-maison-theme .border-white\\/\\[0\\.1\\],
        .idol-maison-theme .border-white\\/\\[0\\.08\\],
        .idol-maison-theme .border-white\\/\\[0\\.07\\],
        .idol-maison-theme .border-white\\/15,
        .idol-maison-theme .border-white\\/10,
        .idol-maison-theme .border-white\\/5 {
          border-color: #E6DCCB !important;
        }
        .idol-maison-theme .border-\\[\\#C4B5FD\\]\\/50,
        .idol-maison-theme .border-\\[\\#C4B5FD\\]\\/45,
        .idol-maison-theme .border-\\[\\#C4B5FD\\]\\/40,
        .idol-maison-theme .border-\\[\\#C4B5FD\\]\\/35,
        .idol-maison-theme .border-\\[\\#C4B5FD\\]\\/30,
        .idol-maison-theme .border-\\[\\#C4B5FD\\]\\/25,
        .idol-maison-theme .border-\\[\\#C4B5FD\\] {
          border-color: #C9A66B !important;
        }

        /* Translucent Surfaces & Inputs */
        .idol-maison-theme .bg-white\\/\\[0\\.07\\],
        .idol-maison-theme .bg-white\\/\\[0\\.06\\],
        .idol-maison-theme .bg-white\\/\\[0\\.04\\],
        .idol-maison-theme .bg-white\\/10,
        .idol-maison-theme .bg-white\\/5 {
          background-color: rgba(235, 224, 208, 0.45) !important;
        }
        .idol-maison-theme input,
        .idol-maison-theme select,
        .idol-maison-theme textarea {
          background-color: #FFFFFF !important;
          color: #18141A !important;
          border-color: #DFD3C1 !important;
        }
        .idol-maison-theme input::placeholder,
        .idol-maison-theme textarea::placeholder {
          color: #9B8F9A !important;
        }
        .idol-maison-theme .bg-red-600 {
          background-color: #B83246 !important;
          color: #FFFFFF !important;
        }
      `}</style>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-xl bg-white border border-[#D4B886] shadow-[0_14px_32px_rgba(24,20,26,0.14)] flex items-center gap-2.5 text-xs text-[#18141A]">
          <CheckCircle2 className="w-4 h-4 text-[#B8860B] shrink-0" />
          <span className="font-medium">
            {typeof toast.message === 'string' ? toast.message : 'Action completed.'}
          </span>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-[#FFFDF9]/90 backdrop-blur-xl border-r border-[#E6DCCB] sticky top-0 h-screen overflow-y-auto">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#18141A]/35 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#FFFDF9] border-r border-[#E6DCCB] h-full overflow-y-auto z-10 shadow-2xl">
            <SidebarContent />
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Header */}
        <header className="lg:hidden sticky top-0 z-30 bg-[#FFFDF9]/90 backdrop-blur-md border-b border-[#E6DCCB] px-4 py-3 flex items-center justify-between">
          <button
            onClick={() => setMobileNavOpen(true)}
            className="p-2 rounded-lg text-[#574F5A] hover:text-[#18141A] hover:bg-[#F5EFE6]"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span
            style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
            className="text-sm font-bold tracking-[0.2em] uppercase text-[#18141A]"
          >
            IDOL ACADEMY
          </span>
          <button
            onClick={() => setActiveRoute('profile')}
            className="text-xs text-[#B8860B] font-semibold"
          >
            Profile
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeRoute === 'dashboard' && (
            <DashboardView
              profile={profile}
              enrollments={enrollments}
              assignments={assignments}
              vaultItems={vaultItems}
              onNavigate={(route, deptKey) => {
                if (deptKey) setSelectedDeptKey(deptKey);
                setActiveRoute(route);
              }}
              onToggleAssignment={async (id, completed) => {
                if (!user) return;
                await updateDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'assignments', id), {
                  completed,
                });
                showToast(completed ? 'Assignment marked complete.' : 'Assignment reopened.');
              }}
            />
          )}

          {activeRoute === 'departments' && (
            <DepartmentsView
              user={user}
              profile={profile}
              enrollments={enrollments}
              selectedDeptKey={selectedDeptKey}
              setSelectedDeptKey={setSelectedDeptKey}
              assignments={assignments}
              onUpdateEnrollment={async (deptKey, patch) => {
                const updated = {
                  ...enrollments,
                  [deptKey]: { ...enrollments[deptKey], ...patch },
                };
                setEnrollments(updated);
                await persistAccountState(profile, updated);
                showToast(`${DEPARTMENTS[deptKey].shortTitle} settings saved.`);
              }}
              onOpenMentor={(mentorKey) => {
                setSelectedMentorKey(mentorKey);
                setActiveRoute('mentors');
              }}
              showToast={showToast}
            />
          )}

          {activeRoute === 'mentors' && (
            <MentorNetworkView
              profile={profile}
              enrollments={enrollments}
              selectedMentorKey={selectedMentorKey}
              setSelectedMentorKey={setSelectedMentorKey}
              mentorChats={mentorChats}
              onUpdateChats={async (nextChats) => {
                setMentorChats(nextChats);
                await persistAccountState(profile, enrollments, nextChats);
              }}
              showToast={showToast}
            />
          )}

          {activeRoute === 'evaluation' && (
            <EvaluationAndMockAuditionView
              user={user}
              profile={profile}
              enrollments={enrollments}
              showToast={showToast}
            />
          )}

          {activeRoute === 'vault' && (
            <PerformanceVaultView
              user={user}
              vaultItems={vaultItems}
              showToast={showToast}
            />
          )}

          {activeRoute === 'auditions' && (
            <AuditionRadarView profile={profile} enrollments={enrollments} />
          )}

          {activeRoute === 'portfolio' && (
            <TraineePortfolioView
              profile={profile}
              enrollments={enrollments}
              vaultItems={vaultItems}
              assignments={assignments}
            />
          )}

          {activeRoute === 'fitness' && (
            <FitnessLabView
              profile={profile}
              onConsultFitnessMentor={() => {
                setSelectedMentorKey('fitness');
                setActiveRoute('mentors');
              }}
            />
          )}

          {activeRoute === 'glowup' && (
            <GlowupStudioView
              onConsultGlowupMentor={() => {
                setSelectedMentorKey('glowup');
                setActiveRoute('mentors');
              }}
            />
          )}

          {activeRoute === 'korean' && <KoreanAcademyView profile={profile} />}

          {activeRoute === 'stage' && (
            <StagePresenceLabView
              profile={profile}
              enrollments={enrollments}
              onConsultMentor={(mKey) => {
                setSelectedMentorKey(mKey);
                setActiveRoute('mentors');
              }}
              showToast={showToast}
            />
          )}

          {activeRoute === 'calendar' && (
            <TrainingCalendarView profile={profile} assignments={assignments} />
          )}

          {activeRoute === 'collaborate' && (
            <CollaborationStudioView
              user={user}
              profile={profile}
              collabPosts={collabPosts}
              showToast={showToast}
            />
          )}

          {activeRoute === 'profile' && (
            <ProfileEditorView
              profile={profile}
              enrollments={enrollments}
              assignments={assignments}
              vaultItems={vaultItems}
              onSave={async (updatedProfile, updatedEnrollments) => {
                setProfile(updatedProfile);
                setEnrollments(updatedEnrollments);
                await persistAccountState(updatedProfile, updatedEnrollments);
                showToast('Profile and department configurations saved.');
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}

// ============================================================================
// MODULE 1: ONBOARDING WIZARD
// ============================================================================
function OnboardingWizard({ onComplete }) {
  const [step, setStep] = useState(1);
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [birthYear, setBirthYear] = useState(2008);
  const [parentConsent, setParentConsent] = useState(false);
  const [country, setCountry] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState('English');
  const [optionalEnabled, setOptionalEnabled] = useState({
    music_production: false,
    modelling_acting: false,
  });
  const [selfLevels, setSelfLevels] = useState({
    dance: 1,
    vocal: 1,
    rap: 1,
    music_production: 1,
    modelling_acting: 1,
  });
  const [availableDays, setAvailableDays] = useState(['Mon', 'Wed', 'Fri', 'Sat']);
  const [weeklyHours, setWeeklyHours] = useState(6);
  const [defaultMode, setDefaultMode] = useState('ai_controlled');
  const [goals, setGoals] = useState(['Global Audition Readiness']);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const currentYear = new Date().getFullYear();
  const isMinor = currentYear - Number(birthYear) < 18;

  const toggleDay = (d) =>
    setAvailableDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));

  const toggleGoal = (g) =>
    setGoals((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));

  const handleOnboardingAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select a valid image file (PNG, JPG, or WebP).');
      return;
    }
    try {
      const compressed = await compressImageFileToDataUrl(file, 320, 0.82);
      setAvatarUrl(compressed);
      setErrorMsg('');
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to process profile photo.');
    }
  };

  const handleFinish = async () => {
    setErrorMsg('');
    if (!displayName.trim() || !username.trim() || !country.trim()) {
      setErrorMsg('Please fill in your display name, trainee handle, and country.');
      setStep(1);
      return;
    }
    if (isMinor && !parentConsent) {
      setErrorMsg('Parent or legal guardian permission is required for trainees under 18.');
      setStep(1);
      return;
    }

    setSubmitting(true);
    try {
      const cleanHandle = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '') || 'trainee';
      const newProfile = {
        displayName: displayName.trim(),
        username: cleanHandle,
        birthYear: Number(birthYear),
        isMinor,
        country: country.trim(),
        preferredLanguage,
        availableDays: availableDays.length ? availableDays : ['Mon', 'Wed', 'Fri'],
        weeklyHours: Number(weeklyHours),
        goals,
        avatarUrl,
        onboardingCompleted: true,
      };

      const newEnrollments = {};
      Object.values(DEPARTMENTS).forEach((dept) => {
        const active = dept.compulsory ? true : Boolean(optionalEnabled[dept.key]);
        // Cap self-reported intake at Stage 3 until verified AI evaluation
        const calibratedStage = Math.min(3, Math.max(1, Number(selfLevels[dept.key] || 1)));
        newEnrollments[dept.key] = {
          department: dept.key,
          isActive: active,
          stageId: calibratedStage,
          aiRecommendedStageId: calibratedStage,
          mode: defaultMode,
          completedModules: [],
        };
      });

      await onComplete(newProfile, newEnrollments);
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to save trainee dossier.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-10 px-4">
      <div className="mb-8">
        <p className="text-xs uppercase tracking-[0.25em] text-[#C4B5FD]">
          IDOL ACADEMY · TRAINEE INTAKE
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1">
          Build Your Digital Trainee Profile
        </h1>
        <div className="grid grid-cols-3 gap-2.5 mt-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className={`h-1.5 rounded-full transition-all ${
                step >= n ? 'bg-[#C4B5FD]' : 'bg-white/10'
              }`}
            />
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="mb-5 p-4 rounded-xl bg-red-950/50 border border-red-500/40 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {step === 1 && (
        <div className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 sm:p-8 space-y-5">
          <h2 className="text-base font-bold text-white">1. Basic Identity & Safety</h2>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 p-4 rounded-xl bg-[#09090D] border border-white/10">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#4C1D95] to-[#1B1B24] border border-[#C4B5FD]/40 flex items-center justify-center text-lg font-bold text-[#C4B5FD] overflow-hidden shrink-0">
              {avatarUrl ? (
                <img src={avatarUrl} alt="Trainee preview" className="w-full h-full object-cover" />
              ) : (
                (displayName.trim() || 'IA').slice(0, 2).toUpperCase()
              )}
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-white">Trainee Profile Picture (Optional)</p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#4C1D95]/45 border border-[#C4B5FD]/40 text-xs font-medium text-white cursor-pointer hover:bg-[#4C1D95]/70 transition">
                  <Camera className="w-3.5 h-3.5 text-[#C4B5FD]" />
                  <span>{avatarUrl ? 'Replace Photo' : 'Upload Profile Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleOnboardingAvatarUpload}
                    className="hidden"
                  />
                </label>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    className="px-2.5 py-1.5 rounded-lg border border-white/15 text-[11px] text-[#A1A1B5] hover:text-white"
                  >
                    Remove
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[#8E8EA4]">
                Automatically optimized and saved to your private trainee dossier.
              </p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1.5">
                Stage / Display Name *
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g., Aria"
                className="w-full rounded-xl bg-[#09090D] border border-white/15 px-4 py-2.5 text-xs text-white focus:border-[#C4B5FD] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1.5">
                Trainee Handle *
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g., aria_kpop"
                className="w-full rounded-xl bg-[#09090D] border border-white/15 px-4 py-2.5 text-xs text-white focus:border-[#C4B5FD] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1.5">
                Birth Year *
              </label>
              <input
                type="number"
                min={1985}
                max={currentYear - 10}
                value={birthYear}
                onChange={(e) => setBirthYear(Number(e.target.value))}
                className="w-full rounded-xl bg-[#09090D] border border-white/15 px-4 py-2.5 text-xs text-white focus:border-[#C4B5FD] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1.5">
                Country / Region *
              </label>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g., India, South Korea, USA"
                className="w-full rounded-xl bg-[#09090D] border border-white/15 px-4 py-2.5 text-xs text-white focus:border-[#C4B5FD] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1.5">
              Preferred Instruction Language
            </label>
            <select
              value={preferredLanguage}
              onChange={(e) => setPreferredLanguage(e.target.value)}
              className="w-full rounded-xl bg-[#09090D] border border-white/15 px-4 py-2.5 text-xs text-white"
            >
              <option value="English">English</option>
              <option value="Korean">Korean (한국어)</option>
              <option value="Japanese">Japanese (日本語)</option>
              <option value="Hindi">Hindi (हिन्दी)</option>
              <option value="Spanish">Spanish (Español)</option>
            </select>
          </div>

          {isMinor && (
            <div className="p-4 rounded-xl bg-[#4C1D95]/20 border border-[#C4B5FD]/35 space-y-2.5">
              <p className="text-xs text-[#E4E4EC] leading-relaxed">
                <strong className="text-white">Youth Privacy Shield:</strong> Trainees under 18
                receive strict private-by-default accounts, hidden contact info, and age-safe
                conditioning guidelines.
              </p>
              <label className="flex items-center gap-2 text-xs text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={parentConsent}
                  onChange={(e) => setParentConsent(e.target.checked)}
                />
                <span>I confirm parent or legal guardian consent to train on IDOL ACADEMY.</span>
              </label>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] font-semibold text-xs hover:bg-white transition"
            >
              Next: Departments <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 sm:p-8 space-y-5">
          <div>
            <h2 className="text-base font-bold text-white">2. Department Baseline Calibration</h2>
            <p className="text-xs text-[#A1A1B5] mt-1">
              Dance, Vocal, and Rap are compulsory. Stages 4–6 unlock via verified AI evaluations.
            </p>
          </div>

          <div className="space-y-3">
            {Object.values(DEPARTMENTS).map((dept) => {
              const active = dept.compulsory ? true : Boolean(optionalEnabled[dept.key]);
              return (
                <div
                  key={dept.key}
                  className={`p-4 rounded-xl border ${
                    active
                      ? 'bg-[#09090D] border-white/15'
                      : 'bg-[#09090D]/50 border-white/5 opacity-70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-semibold text-white">{dept.title}</span>
                      <span className="ml-2 text-[10px] uppercase px-2 py-0.5 rounded bg-[#4C1D95]/45 text-[#C4B5FD]">
                        {dept.compulsory ? 'Compulsory' : 'Optional'}
                      </span>
                      <p className="text-[11px] text-[#8E8EA4] mt-0.5">{dept.tagline}</p>
                    </div>

                    {!dept.compulsory && (
                      <button
                        type="button"
                        onClick={() =>
                          setOptionalEnabled((p) => ({ ...p, [dept.key]: !p[dept.key] }))
                        }
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                          active
                            ? 'bg-[#C4B5FD]/15 border-[#C4B5FD]/40 text-[#C4B5FD]'
                            : 'bg-white/5 border-white/15 text-[#A1A1B5]'
                        }`}
                      >
                        {active ? 'Activated' : 'Activate'}
                      </button>
                    )}
                  </div>

                  {active && (
                    <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between gap-2">
                      <span className="text-xs text-[#A1A1B5]">Starting Experience:</span>
                      <select
                        value={selfLevels[dept.key]}
                        onChange={(e) =>
                          setSelfLevels((p) => ({ ...p, [dept.key]: Number(e.target.value) }))
                        }
                        className="rounded-lg bg-[#121218] border border-white/15 px-3 py-1.5 text-xs text-white"
                      >
                        <option value={1}>Stage 1 · Absolute Beginner</option>
                        <option value={2}>Stage 2 · Beginner</option>
                        <option value={3}>Stage 3 · Intermediate (Diagnostic Baseline)</option>
                      </select>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-white/15 text-xs text-[#A1A1B5] hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] font-semibold text-xs hover:bg-white transition"
            >
              Next: Schedule <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 sm:p-8 space-y-5">
          <h2 className="text-base font-bold text-white">3. Practice Cadence & Progression Mode</h2>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-2">
              Available Practice Days
            </label>
            <div className="flex flex-wrap gap-2">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDay(d)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold border ${
                    availableDays.includes(d)
                      ? 'bg-[#4C1D95]/45 border-[#C4B5FD]/50 text-white'
                      : 'bg-[#09090D] border-white/10 text-[#A1A1B5]'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1.5">
              <span className="text-[#A1A1B5]">Weekly Practice Budget</span>
              <span className="text-[#C4B5FD] font-bold">{weeklyHours} hours / week</span>
            </div>
            <input
              type="range"
              min={2}
              max={20}
              value={weeklyHours}
              onChange={(e) => setWeeklyHours(Number(e.target.value))}
              className="w-full accent-[#C4B5FD]"
            />
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-2">
              Difficulty Progression Mode
            </label>
            <div className="grid sm:grid-cols-2 gap-2.5">
              {Object.entries(TRAINING_MODES).map(([k, v]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setDefaultMode(k)}
                  className={`p-3 rounded-xl border text-left ${
                    defaultMode === k
                      ? 'bg-[#4C1D95]/30 border-[#C4B5FD]/50'
                      : 'bg-[#09090D] border-white/10'
                  }`}
                >
                  <p className="text-xs font-semibold text-white">{v.label}</p>
                  <p className="text-[11px] text-[#8E8EA4] mt-0.5">{v.desc}</p>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-2">
              Primary Objectives
            </label>
            <div className="flex flex-wrap gap-2">
              {[
                'Global Audition Readiness',
                'Vocal Pitch & Breath Support',
                'K-Pop Choreography Precision',
                'Bilingual Rap Flow',
                'Stage Presence & Camera Confidence',
              ].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => toggleGoal(g)}
                  className={`px-3 py-1.5 rounded-lg text-xs border ${
                    goals.includes(g)
                      ? 'bg-[#C4B5FD]/15 border-[#C4B5FD]/40 text-[#C4B5FD]'
                      : 'bg-[#09090D] border-white/10 text-[#A1A1B5]'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-between pt-3 border-t border-white/10">
            <button
              type="button"
              onClick={() => setStep(2)}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-white/15 text-xs text-[#A1A1B5] hover:text-white"
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <button
              type="button"
              onClick={handleFinish}
              disabled={submitting}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] font-semibold text-xs hover:bg-white transition disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Initializing...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" /> Enter IDOL ACADEMY
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// MODULE 2: PERSONAL TRAINEE DASHBOARD
// ============================================================================
function DashboardView({
  profile,
  enrollments,
  assignments,
  vaultItems,
  onNavigate,
  onToggleAssignment,
}) {
  const orderedDepts = Object.values(DEPARTMENTS).sort((a, b) =>
    a.compulsory === b.compulsory ? 0 : a.compulsory ? -1 : 1
  );

  const completedCount = assignments.filter((a) => a.completed).length;

  return (
    <div className="space-y-6">
      {/* Top Hero Header */}
      <div className="rounded-2xl bg-gradient-to-br from-[#1B1B24] via-[#121218] to-[#0E0E14] border border-white/[0.12] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.22em] text-[#C4B5FD]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Trainee Command Center</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1.5">
            Welcome back, {profile.displayName}
          </h1>
          <p className="text-xs text-[#A1A1B5] mt-1">
            Weekly Cadence: <strong className="text-white">{profile.weeklyHours} hrs/wk</strong> ·{' '}
            Days: <strong className="text-white">{profile.availableDays?.join(', ')}</strong> ·{' '}
            Evaluations Archived: <strong className="text-[#C4B5FD]">{vaultItems.length}</strong>
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => onNavigate('evaluation')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] font-bold text-xs hover:bg-white transition shadow-[0_0_24px_rgba(196,181,253,0.3)]"
          >
            <Radio className="w-4 h-4" /> Launch Live AI Eval Booth
          </button>
          <button
            onClick={() => onNavigate('mentors')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-xs font-semibold text-white hover:border-[#C4B5FD]/50 transition"
          >
            <Bot className="w-4 h-4 text-[#C4B5FD]" /> Consult AI Mentors
          </button>
        </div>
      </div>

      {/* Independent Department Cards */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-white">Performance Departments</h2>
          <span className="text-[11px] text-[#8E8EA4]">Independent Stage & Mode Tracking</span>
        </div>

        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {orderedDepts.map((dept) => {
            const enr = enrollments[dept.key] || {
              isActive: dept.compulsory,
              stageId: 1,
              mode: 'ai_controlled',
              completedModules: [],
            };
            const stageObj = STAGES.find((s) => s.id === enr.stageId) || STAGES[0];
            const pct = Math.round(
              ((enr.completedModules?.length || 0) / dept.modules.length) * 100
            );

            return (
              <div
                key={dept.key}
                className={`rounded-2xl bg-[#121218] border border-white/[0.11] p-5 flex flex-col justify-between transition hover:border-[#C4B5FD]/40 ${
                  !enr.isActive ? 'opacity-55' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] uppercase tracking-wider px-2.5 py-0.5 rounded-full ${
                        dept.compulsory
                          ? 'bg-[#4C1D95]/45 text-[#C4B5FD] border border-[#C4B5FD]/30'
                          : 'bg-white/10 text-[#A1A1B5]'
                      }`}
                    >
                      {dept.compulsory
                        ? 'Compulsory Core'
                        : enr.isActive
                        ? 'Optional · Active'
                        : 'Optional · Paused'}
                    </span>
                    <span className="text-xs font-semibold text-[#C4B5FD]">{pct}%</span>
                  </div>

                  <h3 className="text-base font-bold text-white mt-3">{dept.title}</h3>
                  <p className="text-xs text-[#C4B5FD] mt-0.5">
                    {enr.isActive ? stageObj.label : 'Department Inactive'}
                  </p>
                  <p className="text-xs text-[#8E8EA4] mt-2 line-clamp-2">{dept.tagline}</p>

                  <div className="w-full h-1.5 rounded-full bg-white/10 mt-3 overflow-hidden">
                    <div
                      className="h-full bg-[#C4B5FD] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between">
                  <span className="text-[11px] text-[#8E8EA4]">
                    {TRAINING_MODES[enr.mode]?.label}
                  </span>
                  <button
                    onClick={() => onNavigate('departments', dept.key)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#C4B5FD] hover:text-white"
                  >
                    Open <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Weekly Assignments & Quick Academy Links */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl bg-[#121218] border border-white/[0.11] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-white">Weekly Training Assignments</h2>
              <p className="text-xs text-[#8E8EA4]">
                {completedCount} of {assignments.length} completed
              </p>
            </div>
            <button
              onClick={() => onNavigate('departments')}
              className="px-3 py-1.5 rounded-lg bg-[#4C1D95]/45 border border-[#C4B5FD]/35 text-xs text-[#C4B5FD] hover:text-white"
            >
              Generate Weekly Plan
            </button>
          </div>

          {assignments.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#09090D] border border-white/10 text-center">
              <p className="text-xs text-[#A1A1B5]">
                No weekly assignments generated yet. Open any department to generate a personalized
                weekly training plan.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {assignments.slice(0, 5).map((task) => (
                <div
                  key={task.id}
                  onClick={() => onToggleAssignment(task.id, !task.completed)}
                  className="p-3.5 rounded-xl bg-[#09090D] border border-white/10 hover:border-[#C4B5FD]/35 cursor-pointer flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={Boolean(task.completed)}
                      onChange={() => {}}
                      className="mt-1 rounded border-white/20 bg-[#121218]"
                    />
                    <div>
                      <p
                        className={`text-xs font-semibold ${
                          task.completed ? 'line-through text-[#8E8EA4]' : 'text-white'
                        }`}
                      >
                        {task.title}
                      </p>
                      <p className="text-[11px] text-[#8E8EA4] mt-0.5">
                        {DEPARTMENTS[task.department]?.shortTitle} · {task.duration} · Due{' '}
                        {task.deadline}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-[#121218] border border-white/[0.11] p-6 space-y-3">
          <h2 className="text-base font-bold text-white">Academy Intelligence & Studios</h2>
          {[
            {
              title: 'Audition Radar',
              desc: 'Explore verified HYBE, SM, JYP, YG & KQ audition portals + AI eligibility matching.',
              route: 'auditions',
            },
            {
              title: 'Trainee Fitness & Recovery Lab',
              desc: 'Safe stamina conditioning, hydration tracking & injury prevention.',
              route: 'fitness',
            },
            {
              title: 'Korean Language Academy',
              desc: 'Hangul, batchim lyric diction & audition introductions.',
              route: 'korean',
            },
            {
              title: 'Personal Trainee Portfolio',
              desc: 'Export an HTML audition dossier with your department standings.',
              route: 'portfolio',
            },
          ].map((card) => (
            <button
              key={card.route}
              onClick={() => onNavigate(card.route)}
              className="w-full p-3.5 rounded-xl bg-[#09090D] border border-white/10 hover:border-[#C4B5FD]/40 text-left transition flex items-center justify-between gap-3"
            >
              <div>
                <p className="text-xs font-semibold text-white">{card.title}</p>
                <p className="text-[11px] text-[#8E8EA4] mt-0.5">{card.desc}</p>
              </div>
              <ArrowRight className="w-4 h-4 text-[#C4B5FD] shrink-0" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// MODULE 3: FIVE PERFORMANCE DEPARTMENTS & WEEKLY ASSIGNMENT GENERATOR
// ============================================================================
function DepartmentsView({
  user,
  profile,
  enrollments,
  selectedDeptKey,
  setSelectedDeptKey,
  assignments,
  onUpdateEnrollment,
  onOpenMentor,
  showToast,
}) {
  const [generatingPlan, setGeneratingPlan] = useState(false);

  const dept = DEPARTMENTS[selectedDeptKey] || DEPARTMENTS.dance;
  const enr = enrollments[dept.key] || {
    department: dept.key,
    isActive: dept.compulsory,
    stageId: 1,
    aiRecommendedStageId: 1,
    mode: 'ai_controlled',
    completedModules: [],
  };

  const toggleModule = async (modTitle) => {
    const current = enr.completedModules || [];
    const next = current.includes(modTitle)
      ? current.filter((m) => m !== modTitle)
      : [...current, modTitle];
    await onUpdateEnrollment(dept.key, { completedModules: next });
  };

  const generateWeeklyAssignments = async () => {
    if (!user) return;
    setGeneratingPlan(true);
    try {
      const schema = {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            objective: { type: 'STRING' },
            instructions: { type: 'STRING' },
            duration: { type: 'STRING' },
            submissionRequirement: { type: 'STRING' },
            deadline: { type: 'STRING' },
          },
          required: [
            'title',
            'objective',
            'instructions',
            'duration',
            'submissionRequirement',
            'deadline',
          ],
        },
      };

      const stageLabel = STAGES.find((s) => s.id === enr.stageId)?.label || 'Stage 1';
      const tasks = await callGeminiMentor({
        systemPrompt: MENTORS[dept.mentorKey].systemPrompt,
        userPrompt: `Generate 3 balanced, sustainable weekly training assignments for ${profile.displayName} in ${dept.title} (${stageLabel}, Mode: ${TRAINING_MODES[enr.mode]?.label}).
Available practice days: ${profile.availableDays?.join(', ')}. Weekly total hours across all departments: ${profile.weeklyHours} hrs.
Include clear instructions, safe warm-up/recovery balance, and realistic practice durations (20–40 mins each).`,
        jsonSchema: schema,
      });

      for (const t of tasks) {
        await addDoc(collection(db, 'artifacts', appId, 'users', user.uid, 'assignments'), {
          ...t,
          department: dept.key,
          stageId: enr.stageId,
          completed: false,
          createdAt: Date.now(),
        });
      }
      showToast(`Generated ${tasks.length} weekly assignments for ${dept.shortTitle}.`);
    } catch (err) {
      showToast(err?.message || 'Failed to generate weekly assignments.', 'error');
    } finally {
      setGeneratingPlan(false);
    }
  };

  const deptAssignments = assignments.filter((a) => a.department === dept.key);

  return (
    <div className="space-y-6">
      {/* Department Tabs */}
      <div className="flex flex-wrap gap-2">
        {Object.values(DEPARTMENTS).map((d) => {
          const active = d.key === dept.key;
          return (
            <button
              key={d.key}
              onClick={() => setSelectedDeptKey(d.key)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold border transition ${
                active
                  ? 'bg-[#4C1D95]/45 border-[#C4B5FD]/50 text-white'
                  : 'bg-[#121218] border-white/10 text-[#A1A1B5] hover:text-white'
              }`}
            >
              {d.shortTitle} {!d.compulsory && '(Optional)'}
            </button>
          );
        })}
      </div>

      {/* Department Control Header */}
      <div className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#4C1D95]/45 text-[#C4B5FD]">
                {dept.compulsory ? 'Compulsory Department' : 'Optional Department'}
              </span>
              {!dept.compulsory && (
                <button
                  onClick={() => onUpdateEnrollment(dept.key, { isActive: !enr.isActive })}
                  className="text-xs text-[#C4B5FD] underline"
                >
                  {enr.isActive ? 'Deactivate Department' : 'Activate Department'}
                </button>
              )}
            </div>
            <h1 className="text-2xl font-bold text-white mt-2">{dept.title}</h1>
            <p className="text-xs text-[#A1A1B5] mt-1">{dept.tagline}</p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={() => onOpenMentor(dept.mentorKey)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] border border-white/15 text-xs font-semibold text-white hover:border-[#C4B5FD]/50"
            >
              <Bot className="w-4 h-4 text-[#C4B5FD]" /> Open {MENTORS[dept.mentorKey].name.split('·')[0]}
            </button>
            <button
              onClick={generateWeeklyAssignments}
              disabled={generatingPlan || !enr.isActive}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] text-xs font-bold hover:bg-white transition disabled:opacity-40"
            >
              {generatingPlan ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Generating...
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" /> Generate Weekly Tasks
                </>
              )}
            </button>
          </div>
        </div>

        {/* Independent Stage & Training Mode Bar */}
        <div className="grid sm:grid-cols-2 gap-4 pt-4 border-t border-white/10">
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#8E8EA4] mb-1">
              Department Difficulty Stage
            </label>
            <select
              value={enr.stageId}
              onChange={(e) =>
                onUpdateEnrollment(dept.key, { stageId: Number(e.target.value) })
              }
              className="w-full rounded-xl bg-[#09090D] border border-white/15 px-3.5 py-2 text-xs text-white"
            >
              {STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#8E8EA4] mb-1">
              Training Mode
            </label>
            <select
              value={enr.mode}
              onChange={(e) => onUpdateEnrollment(dept.key, { mode: e.target.value })}
              className="w-full rounded-xl bg-[#09090D] border border-white/15 px-3.5 py-2 text-xs text-white"
            >
              {Object.entries(TRAINING_MODES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Curriculum Modules + Department Assignments */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl bg-[#121218] border border-white/[0.11] p-6 space-y-3">
          <h2 className="text-base font-bold text-white">
            Structured Curriculum Modules ({(enr.completedModules || []).length}/
            {dept.modules.length})
          </h2>
          <div className="grid sm:grid-cols-2 gap-2.5">
            {dept.modules.map((mod) => {
              const done = (enr.completedModules || []).includes(mod);
              return (
                <button
                  key={mod}
                  type="button"
                  onClick={() => toggleModule(mod)}
                  className={`p-3 rounded-xl border text-left text-xs transition flex items-start gap-2.5 ${
                    done
                      ? 'bg-[#4C1D95]/25 border-[#C4B5FD]/40 text-white'
                      : 'bg-[#09090D] border-white/10 text-[#A1A1B5] hover:border-white/25'
                  }`}
                >
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      done ? 'text-[#C4B5FD]' : 'text-[#525266]'
                    }`}
                  />
                  <span>{mod}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-[#121218] border border-white/[0.11] p-6 space-y-3">
          <h2 className="text-base font-bold text-white">Active Department Assignments</h2>
          {deptAssignments.length === 0 ? (
            <p className="text-xs text-[#8E8EA4] p-4 rounded-xl bg-[#09090D] border border-white/10">
              Click <strong>Generate Weekly Tasks</strong> above to receive personalized weekly
              assignments calibrated to your stage and available hours.
            </p>
          ) : (
            <div className="space-y-3">
              {deptAssignments.map((a) => (
                <div
                  key={a.id}
                  className="p-4 rounded-xl bg-[#09090D] border border-white/10 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">{a.title}</span>
                    <span className="text-[10px] text-[#C4B5FD]">{a.duration}</span>
                  </div>
                  <p className="text-[11px] text-[#A1A1B5]">{a.instructions}</p>
                  <p className="text-[10px] text-[#8E8EA4]">
                    Submission: {a.submissionRequirement} · Due: {a.deadline}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// MODULE 4: SPECIALIZED AI MENTOR NETWORK (7 DEDICATED MENTORS)
// ============================================================================
function MentorNetworkView({
  profile,
  enrollments,
  selectedMentorKey,
  setSelectedMentorKey,
  mentorChats,
  onUpdateChats,
  showToast,
}) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const mentor = MENTORS[selectedMentorKey] || MENTORS.dance;
  const thread = mentorChats[mentor.key] || [];

  const handleSend = async (customPrompt = null) => {
    const text = (customPrompt || input).trim();
    if (!text || sending) return;

    const nextThread = [...thread, { role: 'user', text, ts: Date.now() }];
    const updatedChats = { ...mentorChats, [mentor.key]: nextThread };
    await onUpdateChats(updatedChats);
    if (!customPrompt) setInput('');
    setSending(true);

    try {
      const deptKey =
        mentor.key === 'production'
          ? 'music_production'
          : mentor.key === 'acting'
          ? 'modelling_acting'
          : mentor.key;
      const enr = enrollments[deptKey];
      const stageInfo = enr
        ? STAGES.find((s) => s.id === enr.stageId)?.label
        : 'Holistic Academy Track';

      const contextPrompt = `Trainee Context:
- Name: ${profile.displayName} (${profile.isMinor ? 'Under 18 Youth Trainee' : 'Adult Trainee'})
- Country & Preferred Language: ${profile.country} / ${profile.preferredLanguage}
- Relevant Department Level: ${stageInfo}
- Weekly Practice Budget: ${profile.weeklyHours} hrs/week
- Goals: ${profile.goals?.join(', ')}

Trainee Message: ${text}`;

      const reply = await callGeminiMentor({
        systemPrompt: mentor.systemPrompt,
        userPrompt: contextPrompt,
      });

      const finalThread = [...nextThread, { role: 'mentor', text: reply, ts: Date.now() }];
      await onUpdateChats({ ...mentorChats, [mentor.key]: finalThread });
    } catch (err) {
      showToast(err.message || 'AI Mentor is temporarily unavailable.', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      {/* Mentor Roster Sidebar */}
      <div className="lg:col-span-4 space-y-2">
        <div className="mb-3">
          <h1 className="text-xl font-bold text-white">AI Mentor Network</h1>
          <p className="text-xs text-[#A1A1B5]">
            7 domain-specialized mentors with persistent feedback history
          </p>
        </div>

        {Object.values(MENTORS).map((m) => {
          const active = m.key === mentor.key;
          const count = (mentorChats[m.key] || []).length;
          return (
            <button
              key={m.key}
              onClick={() => setSelectedMentorKey(m.key)}
              className={`w-full p-3.5 rounded-xl border text-left transition ${
                active
                  ? 'bg-[#4C1D95]/35 border-[#C4B5FD]/50'
                  : 'bg-[#121218] border-white/10 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white">{m.name}</span>
                {count > 0 && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-[#C4B5FD]">
                    {count} msgs
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#C4B5FD] mt-0.5">{m.role}</p>
              <p className="text-[11px] text-[#8E8EA4] mt-1 line-clamp-1">{m.specialty}</p>
            </button>
          );
        })}
      </div>

      {/* Dedicated Mentor Conversation Console */}
      <div className="lg:col-span-8 rounded-2xl bg-[#121218] border border-white/[0.12] flex flex-col h-[620px]">
        <div className="p-5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">{mentor.name}</h2>
            <p className="text-xs text-[#A1A1B5]">{mentor.specialty}</p>
          </div>
          <button
            onClick={() =>
              handleSend(
                `Diagnose my current priorities for ${mentor.role} and give me 2 targeted drills I can practice in 25 minutes today.`
              )
            }
            disabled={sending}
            className="px-3 py-1.5 rounded-lg bg-[#4C1D95]/45 border border-[#C4B5FD]/35 text-xs text-[#C4B5FD] hover:text-white"
          >
            Request Diagnostic Drill
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {thread.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#09090D] border border-white/10 space-y-3">
              <p className="text-sm font-semibold text-white">
                Welcome to {mentor.name.split('·')[0]}'s Studio
              </p>
              <p className="text-xs text-[#A1A1B5] leading-relaxed">
                Ask for technique breakdowns, Korean lyric diction help, choreography retention
                strategies, safe conditioning routines, or structured self-assessment rubrics.
              </p>
              <div className="flex flex-wrap gap-2 pt-2">
                {[
                  'Build a 20-minute warm-up & core drill for my current stage',
                  'What are the top 3 mistakes trainees make at my level?',
                  'Give me a structured self-evaluation checklist before my mock audition',
                ].map((prompt) => (
                  <button
                    key={prompt}
                    onClick={() => handleSend(prompt)}
                    className="text-left text-[11px] px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-[#C4B5FD] hover:border-[#C4B5FD]/40"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            thread.map((msg, i) => (
              <div
                key={i}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-[#4C1D95]/60 border border-[#C4B5FD]/35 text-white'
                      : 'bg-[#09090D] border border-white/10 text-[#E4E4EC]'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-[#C4B5FD]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{mentor.name.split('·')[0]} is analyzing your trainee profile...</span>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-4 border-t border-white/10 flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Message ${mentor.name.split('·')[0]}...`}
            className="flex-1 rounded-xl bg-[#09090D] border border-white/15 px-4 py-2.5 text-xs text-white focus:border-[#C4B5FD] focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="px-4 py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] font-semibold text-xs hover:bg-white transition disabled:opacity-40 inline-flex items-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" /> Send
          </button>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// MODULE 5: LIVE PERFORMANCE & AI EVALUATION STUDIO + PERFORMANCE VAULT
// ============================================================================
function EvaluationAndMockAuditionView({ user, profile, enrollments, showToast }) {
  const [studioMode, setStudioMode] = useState('live_studio'); // 'live_studio' | 'mock_audition'
  const [liveDiscipline, setLiveDiscipline] = useState('dance'); // 'dance' | 'vocal' | 'rap' | 'combined'

  // Live Studio Configuration
  const [bpm, setBpm] = useState(110);
  const [mirrorCamera, setMirrorCamera] = useState(true);
  const [metronomeSound, setMetronomeSound] = useState(true);
  const [beatLoopEnabled, setBeatLoopEnabled] = useState(true);
  const [performancePromptText, setPerformancePromptText] = useState('');
  const [countdown, setCountdown] = useState(0);

  // Live Session Runtime State
  const [isPerforming, setIsPerforming] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [currentBeat, setCurrentBeat] = useState(1);
  const [beatFlash, setBeatFlash] = useState(false);
  const [deviceWarning, setDeviceWarning] = useState('');

  // Live HUD Telemetry Readouts
  const [danceHud, setDanceHud] = useState({
    energy: 0,
    beatSync: 0,
    symmetry: 0,
    centering: 0,
    framesAnalyzed: 0,
  });
  const [vocalHud, setVocalHud] = useState({
    note: '--',
    freq: 0,
    cents: 0,
    stability: 0,
    breathLevel: 0,
  });
  const [rapHud, setRapHud] = useState({
    bar: 1,
    beat: 1,
    pocketScore: 0,
    syllableHits: 0,
    clarityDb: -60,
  });
  const [liveTranscript, setLiveTranscript] = useState('');

  // Captured Artifacts & Evaluation Output
  const [capturedSnapshots, setCapturedSnapshots] = useState([]);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState(null);
  const [recordedAudioBlob, setRecordedAudioBlob] = useState(null);
  const [evaluating, setEvaluating] = useState(false);
  const [report, setReport] = useState(null);

  // Mock Audition State
  const [mockCategory, setMockCategory] = useState('Combined (Vocal + Dance + Intro)');
  const [mockNotes, setMockNotes] = useState('');
  const [mockTimer, setMockTimer] = useState(60);
  const [timerRunning, setTimerRunning] = useState(false);

  // Hardware & Analysis Refs
  const videoRef = useRef(null);
  const analysisCanvasRef = useRef(null);
  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const speechRecRef = useRef(null);
  const animFrameRef = useRef(null);
  const beatTimerRef = useRef(null);
  const elapsedTimerRef = useRef(null);

  // Telemetry Accumulators
  const prevFrameDataRef = useRef(null);
  const lastBeatTimestampRef = useRef(0);
  const danceStatsRef = useRef({
    energies: [],
    syncScores: [],
    symmetries: [],
    centerings: [],
    snapshots: [],
  });
  const vocalStatsRef = useRef({
    notes: [],
    centsDeviations: [],
    rmsValues: [],
  });
  const rapStatsRef = useRef({
    onsets: 0,
    onBeatHits: 0,
    peakDbs: [],
    lastOnsetTime: 0,
  });

  const needsCamera = liveDiscipline === 'dance' || liveDiscipline === 'combined';
  const needsMic =
    liveDiscipline === 'vocal' || liveDiscipline === 'rap' || liveDiscipline === 'combined';

  // Cleanup hardware on unmount or mode switch
  useEffect(() => {
    return () => {
      stopAllHardware();
    };
  }, []);

  useEffect(() => {
    if (!timerRunning) return;
    const interval = setInterval(() => {
      setMockTimer((t) => {
        if (t <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [timerRunning]);

  const stopAllHardware = () => {
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    if (beatTimerRef.current) clearInterval(beatTimerRef.current);
    if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
    try {
      speechRecRef.current?.stop();
    } catch {}
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {}
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
  };

  // Synthesize crisp Web Audio metronome click or hip-hop beat groove
  const triggerBeatAudio = (ctx, beatNum, discipline) => {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    if (discipline === 'rap' && beatLoopEnabled) {
      // Kick on 1 & 3, Snare/Clap on 2 & 4 + Hi-hat subdivision
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      if (beatNum === 1 || beatNum === 3) {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(135, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
        gain.gain.setValueAtTime(0.32, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      } else {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.09);
        gain.gain.setValueAtTime(0.24, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      }
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    } else if (metronomeSound) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(beatNum === 1 ? 880 : 587.33, now);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    }
  };

  const beginLiveSessionWithCountdown = async () => {
    setDeviceWarning('');
    setReport(null);
    setCapturedSnapshots([]);
    setRecordedAudioUrl(null);
    setRecordedAudioBlob(null);
    setLiveTranscript('');

    // Reset accumulators
    prevFrameDataRef.current = null;
    danceStatsRef.current = {
      energies: [],
      syncScores: [],
      symmetries: [],
      centerings: [],
      snapshots: [],
    };
    vocalStatsRef.current = { notes: [], centsDeviations: [], rmsValues: [] };
    rapStatsRef.current = { onsets: 0, onBeatHits: 0, peakDbs: [], lastOnsetTime: 0 };

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setDeviceWarning(
        'Your browser or embedded preview sandbox does not expose navigator.mediaDevices.getUserMedia. Open in a full browser tab with camera/mic permissions enabled, or use the Mock Audition Slate tab.'
      );
      return;
    }

    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: needsCamera ? { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } : false,
        audio: needsMic
          ? { echoCancellation: true, noiseSuppression: true, autoGainControl: false }
          : false,
      });
    } catch (err) {
      setDeviceWarning(
        `Camera/Microphone permission blocked (${err?.name || 'PermissionDenied'}). Allow camera/mic access in your browser site settings and try again.`
      );
      return;
    }

    streamRef.current = stream;

    // 3-2-1 Countdown while attaching camera preview immediately
    setIsPerforming(false);
    for (let c = 3; c >= 1; c--) {
      setCountdown(c);
      if (needsCamera && videoRef.current && videoRef.current.srcObject !== stream) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      await new Promise((r) => setTimeout(r, 850));
    }
    setCountdown(0);
    setIsPerforming(true);
    setElapsedSec(0);

    if (needsCamera && videoRef.current) {
      videoRef.current.srcObject = stream;
      await videoRef.current.play().catch(() => {});
    }

    // Start Elapsed Timer
    const startTs = Date.now();
    elapsedTimerRef.current = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startTs) / 1000));
    }, 500);

    // Setup Audio Context & MediaRecorder if Mic active
    let analyser = null;
    let audioCtx = null;
    if (needsMic) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      audioCtxRef.current = audioCtx;
      const src = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      src.connect(analyser);

      // Record actual audio track for playback & Gemini multimodal analysis
      const audioOnlyStream = new MediaStream(stream.getAudioTracks());
      if (typeof MediaRecorder !== 'undefined') {
        try {
          recordedChunksRef.current = [];
          const preferredMime = MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';
          const recorder = preferredMime
            ? new MediaRecorder(audioOnlyStream, { mimeType: preferredMime })
            : new MediaRecorder(audioOnlyStream);
          recorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data);
          };
          recorder.onstop = () => {
            const mime = recorder.mimeType || 'audio/webm';
            const blob = new Blob(recordedChunksRef.current, { type: mime });
            setRecordedAudioBlob(blob);
            setRecordedAudioUrl(URL.createObjectURL(blob));
          };
          recorder.start(250);
          mediaRecorderRef.current = recorder;
        } catch (recErr) {
          console.warn('MediaRecorder fallback:', recErr);
        }
      }

      // Optional Web Speech API live transcript for Rap & Vocal diction
      const SpeechRecognition =
        window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SpeechRecognition && (liveDiscipline === 'rap' || liveDiscipline === 'vocal')) {
        try {
          const rec = new SpeechRecognition();
          rec.continuous = true;
          rec.interimResults = true;
          rec.lang = profile.preferredLanguage === 'Korean' ? 'ko-KR' : 'en-US';
          rec.onresult = (event) => {
            let full = '';
            for (let i = 0; i < event.results.length; i++) {
              full += event.results[i][0].transcript + ' ';
            }
            setLiveTranscript(full.trim());
          };
          rec.start();
          speechRecRef.current = rec;
        } catch {}
      }
    } else if (metronomeSound) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      audioCtxRef.current = audioCtx;
    }

    // Start BPM Beat Clock
    let beatCounter = 1;
    lastBeatTimestampRef.current = performance.now();
    setCurrentBeat(1);
    setBeatFlash(true);
    setTimeout(() => setBeatFlash(false), 120);
    triggerBeatAudio(audioCtx, 1, liveDiscipline);

    const beatIntervalMs = Math.round(60000 / bpm);
    beatTimerRef.current = setInterval(() => {
      beatCounter = (beatCounter % 4) + 1;
      lastBeatTimestampRef.current = performance.now();
      setCurrentBeat(beatCounter);
      setBeatFlash(true);
      setTimeout(() => setBeatFlash(false), 120);
      triggerBeatAudio(audioCtx, beatCounter, liveDiscipline);
    }, beatIntervalMs);

    // Real-Time Frame & Signal Processing Loop
    const timeDomainBuf = analyser ? new Float32Array(analyser.fftSize) : null;
    let frameTick = 0;

    const processLoop = () => {
      frameTick++;
      const nowPerf = performance.now();

      // 1. COMPUTER VISION DANCE TELEMETRY (HTML5 Canvas Motion & Symmetry Analysis)
      if (needsCamera && videoRef.current && analysisCanvasRef.current) {
        const video = videoRef.current;
        const canvas = analysisCanvasRef.current;
        if (video.readyState >= 2) {
          const w = 160;
          const h = 120;
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(video, 0, 0, w, h);
          const frame = ctx.getImageData(0, 0, w, h).data;

          if (prevFrameDataRef.current) {
            const prev = prevFrameDataRef.current;
            let totalDiff = 0;
            let leftDiff = 0;
            let rightDiff = 0;
            let weightedX = 0;
            let activePixels = 0;

            for (let y = 0; y < h; y += 2) {
              for (let x = 0; x < w; x += 2) {
                const idx = (y * w + x) * 4;
                const d =
                  (Math.abs(frame[idx] - prev[idx]) +
                    Math.abs(frame[idx + 1] - prev[idx + 1]) +
                    Math.abs(frame[idx + 2] - prev[idx + 2])) /
                  3;
                if (d > 18) {
                  totalDiff += d;
                  activePixels++;
                  weightedX += x * d;
                  if (x < w / 2) leftDiff += d;
                  else rightDiff += d;
                }
              }
            }

            const energy = Math.min(100, Math.round((totalDiff / (w * h * 0.25)) * 12));
            const lrTotal = leftDiff + rightDiff;
            const symmetry =
              lrTotal > 100
                ? Math.max(45, Math.round(100 - (Math.abs(leftDiff - rightDiff) / lrTotal) * 85))
                : 88;
            const centerX = activePixels > 0 ? weightedX / totalDiff : w / 2;
            const centering = Math.max(
              40,
              Math.round(100 - (Math.abs(centerX - w / 2) / (w / 2)) * 90)
            );

            // Measure beat-sync alignment when movement peaks near BPM pulse
            const msSinceBeat = nowPerf - lastBeatTimestampRef.current;
            const halfBeat = beatIntervalMs / 2;
            const distToNearestBeat = Math.min(msSinceBeat, Math.abs(beatIntervalMs - msSinceBeat));
            const beatSync =
              energy > 15
                ? Math.max(45, Math.round(100 - (distToNearestBeat / halfBeat) * 55))
                : danceStatsRef.current.syncScores.slice(-1)[0] || 75;

            danceStatsRef.current.energies.push(energy);
            danceStatsRef.current.symmetries.push(symmetry);
            danceStatsRef.current.centerings.push(centering);
            danceStatsRef.current.syncScores.push(beatSync);

            // Capture up to 3 clean keyframe snapshots across the take for Gemini visual inspection
            if (
              frameTick % 75 === 30 &&
              danceStatsRef.current.snapshots.length < 3 &&
              energy > 6
            ) {
              const snapCanvas = document.createElement('canvas');
              snapCanvas.width = 480;
              snapCanvas.height = 360;
              snapCanvas.getContext('2d').drawImage(video, 0, 0, 480, 360);
              const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.78);
              danceStatsRef.current.snapshots.push(dataUrl);
            }

            if (frameTick % 4 === 0) {
              setDanceHud({
                energy,
                beatSync,
                symmetry,
                centering,
                framesAnalyzed: danceStatsRef.current.energies.length,
              });
            }
          }
          prevFrameDataRef.current = new Uint8ClampedArray(frame);
        }
      }

      // 2. LIVE VOCAL & RAP ACOUSTIC TELEMETRY
      if (needsMic && analyser && timeDomainBuf && audioCtx) {
        analyser.getFloatTimeDomainData(timeDomainBuf);

        // Vocal Pitch & Stability
        if (liveDiscipline === 'vocal' || liveDiscipline === 'combined') {
          const pitch = detectPitchAutocorrelation(timeDomainBuf, audioCtx.sampleRate);
          if (pitch) {
            vocalStatsRef.current.notes.push(pitch.noteName);
            vocalStatsRef.current.centsDeviations.push(Math.abs(pitch.cents));
            vocalStatsRef.current.rmsValues.push(pitch.rms);

            const recentDevs = vocalStatsRef.current.centsDeviations.slice(-25);
            const avgDev =
              recentDevs.reduce((a, b) => a + b, 0) / Math.max(1, recentDevs.length);
            const stability = Math.max(35, Math.round(100 - avgDev * 1.4));
            const breathLevel = Math.min(100, Math.round(pitch.rms * 420));

            if (frameTick % 3 === 0) {
              setVocalHud({
                note: pitch.noteName,
                freq: pitch.freq,
                cents: pitch.cents,
                stability,
                breathLevel,
              });
            }
          }
        }

        // Rap Rhythmic Pocket & Syllable Onset Detection
        if (liveDiscipline === 'rap' || liveDiscipline === 'combined') {
          let sum = 0;
          for (let i = 0; i < timeDomainBuf.length; i++) sum += timeDomainBuf[i] * timeDomainBuf[i];
          const rms = Math.sqrt(sum / timeDomainBuf.length);
          const db = rms > 0.0001 ? Math.max(-60, Math.round(20 * Math.log10(rms))) : -60;
          rapStatsRef.current.peakDbs.push(db);

          // Detect percussive syllable onset transient
          if (db > -28 && nowPerf - rapStatsRef.current.lastOnsetTime > 140) {
            rapStatsRef.current.lastOnsetTime = nowPerf;
            rapStatsRef.current.onsets++;

            // Check alignment to 16th-note subdivision grid
            const sixteenthMs = beatIntervalMs / 4;
            const msIntoBeat = (nowPerf - lastBeatTimestampRef.current) % sixteenthMs;
            const gridError = Math.min(msIntoBeat, sixteenthMs - msIntoBeat);
            if (gridError < sixteenthMs * 0.34) {
              rapStatsRef.current.onBeatHits++;
            }
          }

          if (frameTick % 3 === 0) {
            const pocket =
              rapStatsRef.current.onsets > 0
                ? Math.min(
                    100,
                    Math.round(
                      (rapStatsRef.current.onBeatHits / rapStatsRef.current.onsets) * 100
                    )
                  )
                : 0;
            const totalBeats = Math.floor((nowPerf - startTs) / beatIntervalMs);
            setRapHud({
              bar: Math.floor(totalBeats / 4) + 1,
              beat: (totalBeats % 4) + 1,
              pocketScore: pocket,
              syllableHits: rapStatsRef.current.onsets,
              clarityDb: db,
            });
          }
        }
      }

      animFrameRef.current = requestAnimationFrame(processLoop);
    };

    animFrameRef.current = requestAnimationFrame(processLoop);
  };

  const stopAndEvaluateLiveTake = async () => {
    setIsPerforming(false);
    stopAllHardware();

    // Give MediaRecorder 250ms to finalize audio blob
    await new Promise((r) => setTimeout(r, 250));

    const snaps = danceStatsRef.current.snapshots;
    setCapturedSnapshots(snaps);

    const avg = (arr) =>
      arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0;

    const danceSummary = {
      framesAnalyzed: danceStatsRef.current.energies.length,
      avgMovementEnergy: avg(danceStatsRef.current.energies),
      avgBeatSyncAlignment: avg(danceStatsRef.current.syncScores),
      avgBodySymmetry: avg(danceStatsRef.current.symmetries),
      avgSpatialCentering: avg(danceStatsRef.current.centerings),
      keyframesCaptured: snaps.length,
    };

    const vocalSummary = {
      voicedFrames: vocalStatsRef.current.notes.length,
      avgCentsDeviation: avg(vocalStatsRef.current.centsDeviations),
      pitchStabilityScore:
        vocalStatsRef.current.centsDeviations.length > 0
          ? Math.max(35, Math.round(100 - avg(vocalStatsRef.current.centsDeviations) * 1.4))
          : 0,
      sampleNotesDetected: [...new Set(vocalStatsRef.current.notes)].slice(0, 10),
    };

    const rapSummary = {
      syllableOnsetsDetected: rapStatsRef.current.onsets,
      rhythmicPocketAccuracy:
        rapStatsRef.current.onsets > 0
          ? Math.round((rapStatsRef.current.onBeatHits / rapStatsRef.current.onsets) * 100)
          : 0,
      avgDeliveryDb: avg(rapStatsRef.current.peakDbs.filter((d) => d > -55)),
      liveSpeechTranscript: liveTranscript || 'No speech transcript captured',
    };

    setEvaluating(true);
    try {
      const schema = {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          dataTransparencyNotice: { type: 'STRING' },
          measurableTelemetryBreakdown: { type: 'ARRAY', items: { type: 'STRING' } },
          strengths: { type: 'ARRAY', items: { type: 'STRING' } },
          improvementAreas: { type: 'ARRAY', items: { type: 'STRING' } },
          recommendedDrills: { type: 'ARRAY', items: { type: 'STRING' } },
          readinessSummary: { type: 'STRING' },
        },
        required: [
          'title',
          'dataTransparencyNotice',
          'measurableTelemetryBreakdown',
          'strengths',
          'improvementAreas',
          'recommendedDrills',
          'readinessSummary',
        ],
      };

      const inlineAttachments = [];
      // Attach captured dance keyframes as inline images for real visual posture/line review
      if (needsCamera && snaps.length > 0) {
        snaps.slice(0, 2).forEach((dataUrl) => {
          const base64 = dataUrl.split(',')[1];
          if (base64) inlineAttachments.push({ mimeType: 'image/jpeg', data: base64 });
        });
      }

      // Attach recorded audio blob if available and under 2MB
      if (needsMic && recordedChunksRef.current.length > 0) {
        const mime = mediaRecorderRef.current?.mimeType || 'audio/webm';
        const audioBlob = new Blob(recordedChunksRef.current, { type: mime });
        if (audioBlob.size > 500 && audioBlob.size < 2 * 1024 * 1024) {
          const b64Audio = await blobToBase64(audioBlob);
          if (b64Audio) inlineAttachments.push({ mimeType: mime, data: b64Audio });
        }
      }

      const mentorKey =
        liveDiscipline === 'combined' ? 'dance' : liveDiscipline;
      const stageId = enrollments[mentorKey]?.stageId || 1;

      const userPrompt = `Evaluate this LIVE IN-FRONT-OF-MENTOR ${liveDiscipline.toUpperCase()} PERFORMANCE TAKE for trainee ${profile.displayName} (Stage ${stageId}, BPM: ${bpm}, Duration: ${elapsedSec}s).

REAL MEASURED TELEMETRY CAPTURED DURING LIVE TAKE:
${needsCamera ? `DANCE COMPUTER-VISION TELEMETRY: ${JSON.stringify(danceSummary)}` : ''}
${
  liveDiscipline === 'vocal' || liveDiscipline === 'combined'
    ? `VOCAL ACOUSTIC TELEMETRY: ${JSON.stringify(vocalSummary)}`
    : ''
}
${
  liveDiscipline === 'rap' || liveDiscipline === 'combined'
    ? `RAP FLOW & POCKET TELEMETRY: ${JSON.stringify(rapSummary)}`
    : ''
}
TRAINEE REFERENCE LYRICS / ROUTINE PROMPT: ${performancePromptText || 'Freestyle / Unscripted'}
ATTACHED MEDIA: ${
        inlineAttachments.length
          ? `${inlineAttachments.length} real captured media artifact(s) attached inline`
          : 'Telemetry & transcript only'
      }

CRITICAL ACADEMY INTEGRITY RULES:
1. Base your evaluation strictly on the real telemetry numbers, attached keyframes/audio, and transcript provided above. Never invent metrics that were not captured.
2. Distinguish between objectively measured telemetry (beat-sync %, pitch cents stability, pocket accuracy, posture in captured frames) and subjective artistic coaching.
3. For Vocal/Rap, never encourage throat strain or pushing.`;

      const result = await callGeminiMentor({
        systemPrompt: MENTORS[mentorKey].systemPrompt,
        userPrompt,
        jsonSchema: schema,
        inlineAttachments,
      });

      setReport(result);

      if (user) {
        await addDoc(collection(db, 'artifacts', appId, 'users', user.uid, 'vault'), {
          title: result.title,
          department: liveDiscipline === 'combined' ? 'mock_audition' : liveDiscipline,
          mediaFileName: `Live ${liveDiscipline.toUpperCase()} Studio Take (${elapsedSec}s @ ${bpm} BPM)`,
          notes: performancePromptText || liveTranscript || 'Live Mentor Session',
          aiReport: result,
          private: true,
          createdAt: Date.now(),
        });
        showToast('Live performance evaluated by AI Mentor & saved to Performance Vault.');
      }
    } catch (err) {
      showToast(err.message || 'Could not complete live evaluation.', 'error');
    } finally {
      setEvaluating(false);
    }
  };

  const runMockAuditionReport = async () => {
    if (!mockNotes.trim()) {
      showToast('Please enter your audition slate, song/routine choice, and self-review.', 'error');
      return;
    }
    setEvaluating(true);
    setReport(null);
    try {
      const schema = {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          dataTransparencyNotice: { type: 'STRING' },
          measurableTelemetryBreakdown: { type: 'ARRAY', items: { type: 'STRING' } },
          strengths: { type: 'ARRAY', items: { type: 'STRING' } },
          improvementAreas: { type: 'ARRAY', items: { type: 'STRING' } },
          recommendedDrills: { type: 'ARRAY', items: { type: 'STRING' } },
          readinessSummary: { type: 'STRING' },
        },
        required: [
          'title',
          'dataTransparencyNotice',
          'measurableTelemetryBreakdown',
          'strengths',
          'improvementAreas',
          'recommendedDrills',
          'readinessSummary',
        ],
      };

      const res = await callGeminiMentor({
        systemPrompt: MENTORS.dance.systemPrompt,
        userPrompt: `Conduct a structured IDOL ACADEMY Mock Audition Panel Report for ${profile.displayName}.
Category: ${mockCategory}
Submitted Audition Slate & Self-Review: ${mockNotes}
Clearly state that mock audition feedback is for training readiness and does not represent actual entertainment company decisions.`,
        jsonSchema: schema,
      });
      setReport(res);
      if (user) {
        await addDoc(collection(db, 'artifacts', appId, 'users', user.uid, 'vault'), {
          title: res.title,
          department: 'mock_audition',
          mediaFileName: 'Mock Audition Panel Log',
          notes: mockNotes,
          aiReport: res,
          private: true,
          createdAt: Date.now(),
        });
        showToast('Mock audition report archived to Performance Vault.');
      }
    } catch (err) {
      showToast(err.message || 'Mock audition evaluation failed.', 'error');
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Top Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.22em] text-[#C4B5FD]">
            <Radio className="w-3.5 h-3.5" />
            <span>Real-Time Camera & Microphone Studio</span>
          </div>
          <h1 className="text-2xl font-bold text-white mt-1">
            Live Performance & AI Evaluation Studio
          </h1>
        </div>

        <div className="flex rounded-xl bg-[#121218] border border-white/10 p-1">
          <button
            onClick={() => {
              if (!isPerforming) {
                setStudioMode('live_studio');
                setReport(null);
              }
            }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition ${
              studioMode === 'live_studio' ? 'bg-[#4C1D95] text-white' : 'text-[#A1A1B5]'
            }`}
          >
            Live AI Mentor Booth
          </button>
          <button
            onClick={() => {
              if (!isPerforming) {
                setStudioMode('mock_audition');
                setReport(null);
              }
            }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition ${
              studioMode === 'mock_audition' ? 'bg-[#4C1D95] text-white' : 'text-[#A1A1B5]'
            }`}
          >
            Mock Audition Slate
          </button>
        </div>
      </div>

      {studioMode === 'live_studio' ? (
        <>
          {/* Discipline Selector Pills */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              {
                id: 'dance',
                title: 'Live Dance Eval',
                sub: 'Webcam Motion + Beat Sync',
                mentor: 'Director Seo',
              },
              {
                id: 'vocal',
                title: 'Live Vocal Eval',
                sub: 'Mic Pitch Tuner + Breath',
                mentor: 'Coach Min',
              },
              {
                id: 'rap',
                title: 'Live Rap Eval',
                sub: 'Beat Loop + Flow Pocket',
                mentor: 'Producer J-One',
              },
              {
                id: 'combined',
                title: 'Combined Idol Stage',
                sub: 'Camera + Mic Live Together',
                mentor: 'Full Mentor Panel',
              },
            ].map((item) => {
              const active = liveDiscipline === item.id;
              return (
                <button
                  key={item.id}
                  disabled={isPerforming}
                  onClick={() => {
                    setLiveDiscipline(item.id);
                    setReport(null);
                    setDeviceWarning('');
                  }}
                  className={`p-4 rounded-2xl border text-left transition disabled:opacity-50 ${
                    active
                      ? 'bg-[#4C1D95]/35 border-[#C4B5FD]/50 shadow-[0_0_24px_rgba(76,29,149,0.28)]'
                      : 'bg-[#121218] border-white/10 hover:border-white/25'
                  }`}
                >
                  <p className="text-sm font-bold text-white">{item.title}</p>
                  <p className="text-[11px] text-[#C4B5FD] mt-0.5">{item.sub}</p>
                  <p className="text-[10px] text-[#8E8EA4] mt-1">Mentor: {item.mentor}</p>
                </button>
              );
            })}
          </div>

          {deviceWarning && (
            <div className="p-4 rounded-xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-xs flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{deviceWarning}</span>
            </div>
          )}

          {/* Main Live Performance Stage + AI Mentor Evaluation Grid */}
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Left 7 Cols: Live Camera / Acoustic Telemetry Stage */}
            <div className="lg:col-span-7 rounded-2xl bg-[#121218] border border-white/[0.12] p-5 sm:p-6 space-y-5">
              {/* Studio Controls Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
                <div className="flex flex-wrap items-center gap-3">
                  <div>
                    <label className="block text-[10px] uppercase tracking-wider text-[#8E8EA4]">
                      Tempo (BPM)
                    </label>
                    <select
                      disabled={isPerforming}
                      value={bpm}
                      onChange={(e) => setBpm(Number(e.target.value))}
                      className="mt-1 rounded-lg bg-[#09090D] border border-white/15 px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value={85}>85 BPM (Slow Groove / Ballad)</option>
                      <option value={100}>100 BPM (Mid-Tempo R&B / Pop)</option>
                      <option value={110}>110 BPM (Standard K-Pop)</option>
                      <option value={125}>125 BPM (High-Energy Dance)</option>
                      <option value={135}>135 BPM (Double-Time Rap)</option>
                    </select>
                  </div>

                  {needsCamera && (
                    <button
                      type="button"
                      onClick={() => setMirrorCamera(!mirrorCamera)}
                      className="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#09090D] border border-white/15 text-xs text-[#E4E4EC] hover:border-[#C4B5FD]/40"
                    >
                      <FlipHorizontal className="w-3.5 h-3.5 text-[#C4B5FD]" />
                      {mirrorCamera ? 'Mirrored' : 'Standard'}
                    </button>
                  )}

                  {liveDiscipline === 'rap' ? (
                    <button
                      type="button"
                      onClick={() => setBeatLoopEnabled(!beatLoopEnabled)}
                      className={`mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs ${
                        beatLoopEnabled
                          ? 'bg-[#4C1D95]/40 border-[#C4B5FD]/40 text-white'
                          : 'bg-[#09090D] border-white/15 text-[#8E8EA4]'
                      }`}
                    >
                      <Headphones className="w-3.5 h-3.5 text-[#C4B5FD]" />
                      {beatLoopEnabled ? 'Synth Beat ON' : 'Beat Muted'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setMetronomeSound(!metronomeSound)}
                      className={`mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs ${
                        metronomeSound
                          ? 'bg-[#4C1D95]/40 border-[#C4B5FD]/40 text-white'
                          : 'bg-[#09090D] border-white/15 text-[#8E8EA4]'
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5 text-[#C4B5FD]" />
                      {metronomeSound ? 'Click ON' : 'Click Muted'}
                    </button>
                  )}
                </div>

                {/* 4-Beat Visual Pulse Bar */}
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4].map((b) => (
                    <div
                      key={b}
                      className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold transition-all ${
                        isPerforming && currentBeat === b
                          ? 'bg-[#C4B5FD] text-[#09090D] scale-110 shadow-[0_0_15px_#C4B5FD]'
                          : 'bg-[#09090D] border border-white/10 text-[#8E8EA4]'
                      }`}
                    >
                      {b}
                    </div>
                  ))}
                </div>
              </div>

              {/* Live Stage Viewport */}
              <div className="relative rounded-2xl bg-[#09090D] border border-white/10 overflow-hidden min-h-[290px] flex flex-col justify-between">
                {needsCamera ? (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className={`w-full h-[310px] object-cover ${
                        mirrorCamera ? 'scale-x-[-1]' : ''
                      } ${!isPerforming && countdown === 0 ? 'opacity-25' : 'opacity-100'}`}
                    />
                    <canvas ref={analysisCanvasRef} className="hidden" />
                  </>
                ) : (
                  <div className="h-[260px] flex flex-col items-center justify-center p-6 text-center">
                    <div
                      className={`w-20 h-20 rounded-full flex items-center justify-center border transition-all ${
                        isPerforming
                          ? 'bg-[#4C1D95]/40 border-[#C4B5FD] shadow-[0_0_35px_rgba(196,181,253,0.35)]'
                          : 'bg-[#121218] border-white/15'
                      }`}
                    >
                      <Mic className="w-8 h-8 text-[#C4B5FD]" />
                    </div>
                    <p className="text-sm font-semibold text-white mt-4">
                      {liveDiscipline === 'vocal'
                        ? 'Live Vocal Pitch & Resonance Booth'
                        : 'Live Rap Flow & Beat-Pocket Booth'}
                    </p>
                    <p className="text-xs text-[#8E8EA4] mt-1 max-w-md">
                      {liveDiscipline === 'vocal'
                        ? 'Sing sustained notes, scales, or your audition cut. Pitch accuracy (Hz/cents) and breath stability are tracked live.'
                        : 'Rap over the synthesized beat loop or acapella. Syllable transients and rhythmic pocket alignment are tracked live.'}
                    </p>
                  </div>
                )}

                {/* Countdown Overlay */}
                {countdown > 0 && (
                  <div className="absolute inset-0 bg-black/75 backdrop-blur-sm flex flex-col items-center justify-center z-20">
                    <span className="text-xs uppercase tracking-[0.25em] text-[#C4B5FD]">
                      Take Positions
                    </span>
                    <span className="text-6xl font-black text-white mt-2">{countdown}</span>
                  </div>
                )}

                {/* Idle Start Overlay */}
                {!isPerforming && countdown === 0 && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/45 p-4 text-center">
                    <button
                      onClick={beginLiveSessionWithCountdown}
                      disabled={evaluating}
                      className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-2xl bg-[#C4B5FD] text-[#09090D] font-bold text-xs uppercase tracking-wider hover:bg-white transition shadow-[0_0_30px_rgba(196,181,253,0.4)] disabled:opacity-50"
                    >
                      <Play className="w-4 h-4 fill-current" /> Start Live Performance Take
                    </button>
                    <p className="text-[11px] text-[#E4E4EC] mt-2.5">
                      Includes 3-second countdown · Real-time telemetry · Direct AI Mentor critique
                    </p>
                  </div>
                )}

                {/* Live Recording Badge & Stop Trigger */}
                {isPerforming && (
                  <div className="absolute top-3 left-3 right-3 flex items-center justify-between z-10">
                    <div className="px-3 py-1.5 rounded-full bg-black/75 border border-red-500/50 flex items-center gap-2 text-xs font-semibold text-white">
                      <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                      <span>
                        LIVE MENTOR SESSION · {Math.floor(elapsedSec / 60)}:
                        {String(elapsedSec % 60).padStart(2, '0')}
                      </span>
                    </div>

                    <button
                      onClick={stopAndEvaluateLiveTake}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-lg"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" /> Finish & Evaluate Take
                    </button>
                  </div>
                )}

                {/* Live Telemetry HUD Strip at Bottom of Viewport */}
                {isPerforming && (
                  <div className="p-3 bg-black/80 backdrop-blur-md border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center z-10">
                    {needsCamera && (
                      <>
                        <div className="p-2 rounded-lg bg-white/[0.04]">
                          <p className="text-[10px] text-[#8E8EA4]">Movement Energy</p>
                          <p className="text-xs font-bold text-white">{danceHud.energy}%</p>
                        </div>
                        <div className="p-2 rounded-lg bg-white/[0.04]">
                          <p className="text-[10px] text-[#8E8EA4]">Beat-Sync Timing</p>
                          <p className="text-xs font-bold text-[#C4B5FD]">{danceHud.beatSync}%</p>
                        </div>
                        <div className="p-2 rounded-lg bg-white/[0.04]">
                          <p className="text-[10px] text-[#8E8EA4]">Body Symmetry</p>
                          <p className="text-xs font-bold text-emerald-300">
                            {danceHud.symmetry}%
                          </p>
                        </div>
                        <div className="p-2 rounded-lg bg-white/[0.04]">
                          <p className="text-[10px] text-[#8E8EA4]">Frame Centering</p>
                          <p className="text-xs font-bold text-white">{danceHud.centering}%</p>
                        </div>
                      </>
                    )}

                    {(liveDiscipline === 'vocal' || liveDiscipline === 'combined') && (
                      <>
                        <div className="p-2 rounded-lg bg-white/[0.04]">
                          <p className="text-[10px] text-[#8E8EA4]">Detected Pitch</p>
                          <p className="text-xs font-bold text-[#C4B5FD]">
                            {vocalHud.note} ({vocalHud.freq}Hz)
                          </p>
                        </div>
                        <div className="p-2 rounded-lg bg-white/[0.04]">
                          <p className="text-[10px] text-[#8E8EA4]">Tuning Offset</p>
                          <p className="text-xs font-bold text-white">
                            {vocalHud.cents > 0 ? `+${vocalHud.cents}` : vocalHud.cents} cents
                          </p>
                        </div>
                        <div className="p-2 rounded-lg bg-white/[0.04]">
                          <p className="text-[10px] text-[#8E8EA4]">Pitch Stability</p>
                          <p className="text-xs font-bold text-emerald-300">
                            {vocalHud.stability}%
                          </p>
                        </div>
                        <div className="p-2 rounded-lg bg-white/[0.04]">
                          <p className="text-[10px] text-[#8E8EA4]">Breath Projection</p>
                          <p className="text-xs font-bold text-white">{vocalHud.breathLevel}%</p>
                        </div>
                      </>
                    )}

                    {liveDiscipline === 'rap' && (
                      <>
                        <div className="p-2 rounded-lg bg-white/[0.04]">
                          <p className="text-[10px] text-[#8E8EA4]">Bar · Beat</p>
                          <p className="text-xs font-bold text-white">
                            Bar {rapHud.bar} · {rapHud.beat}/4
                          </p>
                        </div>
                        <div className="p-2 rounded-lg bg-white/[0.04]">
                          <p className="text-[10px] text-[#8E8EA4]">Beat Pocket Hit</p>
                          <p className="text-xs font-bold text-[#C4B5FD]">{rapHud.pocketScore}%</p>
                        </div>
                        <div className="p-2 rounded-lg bg-white/[0.04]">
                          <p className="text-[10px] text-[#8E8EA4]">Syllable Transients</p>
                          <p className="text-xs font-bold text-emerald-300">
                            {rapHud.syllableHits}
                          </p>
                        </div>
                        <div className="p-2 rounded-lg bg-white/[0.04]">
                          <p className="text-[10px] text-[#8E8EA4]">Delivery Punch</p>
                          <p className="text-xs font-bold text-white">{rapHud.clarityDb} dB</p>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Optional Teleprompter / Lyrics / Routine Notes */}
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1.5">
                  {liveDiscipline === 'dance'
                    ? 'Routine / Choreography Focus Prompt (Optional)'
                    : 'Lyrics / Korean Diction Line / Teleprompter Notes (Optional)'}
                </label>
                <textarea
                  rows={2}
                  value={performancePromptText}
                  onChange={(e) => setPerformancePromptText(e.target.value)}
                  placeholder={
                    liveDiscipline === 'dance'
                      ? 'e.g., Chorus 8-count chest isolations + sharp arm angles on counts 1, 3, 5...'
                      : 'Paste your Korean/English verse or vocal phrase here so your AI Mentor can cross-check diction and lyric structure...'
                  }
                  className="w-full rounded-xl bg-[#09090D] border border-white/15 p-3 text-xs text-white focus:border-[#C4B5FD] focus:outline-none"
                />
              </div>

              {/* Live Speech Transcript Preview */}
              {liveTranscript && (
                <div className="p-3 rounded-xl bg-[#09090D] border border-white/10">
                  <p className="text-[10px] uppercase tracking-wider text-[#C4B5FD] mb-1">
                    Captured Live Diction Transcript
                  </p>
                  <p className="text-xs text-[#E4E4EC]">{liveTranscript}</p>
                </div>
              )}

              {/* Playback & Captured Keyframes After Take */}
              {(recordedAudioUrl || capturedSnapshots.length > 0) && (
                <div className="p-4 rounded-xl bg-[#09090D] border border-white/10 space-y-3">
                  <p className="text-xs font-semibold text-white">Captured Take Artifacts</p>
                  {recordedAudioUrl && (
                    <audio controls src={recordedAudioUrl} className="w-full h-9" />
                  )}
                  {capturedSnapshots.length > 0 && (
                    <div className="grid grid-cols-3 gap-2">
                      {capturedSnapshots.map((src, i) => (
                        <img
                          key={i}
                          src={src}
                          alt={`Keyframe ${i + 1}`}
                          className="rounded-lg border border-white/15 object-cover h-20 w-full"
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right 5 Cols: AI Mentor Live Evaluation Report */}
            <div className="lg:col-span-5">
              {evaluating ? (
                <div className="rounded-2xl bg-[#121218] border border-[#C4B5FD]/35 p-10 flex flex-col items-center justify-center text-center h-full">
                  <Loader2 className="w-8 h-8 text-[#C4B5FD] animate-spin mb-3" />
                  <h3 className="text-sm font-bold text-white">
                    AI Mentor Reviewing Live Performance...
                  </h3>
                  <p className="text-xs text-[#A1A1B5] mt-1 max-w-xs">
                    Analyzing captured telemetry, timing metrics, and media artifacts to prepare
                    your structured critique.
                  </p>
                </div>
              ) : (
                <EvaluationReportCard report={report} />
              )}
            </div>
          </div>
        </>
      ) : (
        /* Mock Audition Slate Mode */
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Mock Audition Slate Booth</h2>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-bold text-[#C4B5FD] bg-[#09090D] px-3 py-1 rounded-lg border border-white/10">
                  00:{String(mockTimer).padStart(2, '0')}
                </span>
                <button
                  onClick={() => {
                    if (mockTimer === 0) setMockTimer(60);
                    setTimerRunning(!timerRunning);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#4C1D95]/50 border border-[#C4B5FD]/40 text-xs text-white"
                >
                  {timerRunning ? 'Pause' : 'Start 60s Timer'}
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-950/30 border border-amber-500/25 text-[11px] text-amber-200/90">
              Disclaimer: Mock auditions simulate professional agency evaluation rubrics for
              training readiness only and do not represent actual entertainment company decisions.
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1.5">
                Audition Scenario Track
              </label>
              <select
                value={mockCategory}
                onChange={(e) => setMockCategory(e.target.value)}
                className="w-full rounded-xl bg-[#09090D] border border-white/15 px-4 py-2.5 text-xs text-white"
              >
                <option>Combined (Vocal + Dance + Audition Intro)</option>
                <option>Vocal Focus (60-Second Acapella Cut)</option>
                <option>Dance Focus (Choreography + Freestyle 8-Count)</option>
                <option>Rap Focus (16-Bar Bilingual Verse)</option>
                <option>Camera Presence & Self-Introduction Slate</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1.5">
                Audition Slate Script, Song/Routine Choice & Self-Review *
              </label>
              <textarea
                rows={5}
                value={mockNotes}
                onChange={(e) => setMockNotes(e.target.value)}
                placeholder="Write your Korean/English audition introduction, describe your song/choreography selection, and note how you maintained camera focus and stamina..."
                className="w-full rounded-xl bg-[#09090D] border border-white/15 p-3.5 text-xs text-white focus:border-[#C4B5FD] focus:outline-none"
              />
            </div>

            <button
              onClick={runMockAuditionReport}
              disabled={evaluating}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#C4B5FD] text-[#09090D] font-semibold text-xs hover:bg-white transition disabled:opacity-50"
            >
              {evaluating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Compiling Audition Panel Report...
                </>
              ) : (
                <>
                  <Award className="w-4 h-4" /> Submit Mock Audition for Panel Report
                </>
              )}
            </button>
          </div>

          <EvaluationReportCard report={report} />
        </div>
      )}
    </div>
  );
}

function EvaluationReportCard({ report }) {
  if (!report) {
    return (
      <div className="rounded-2xl bg-[#121218] border border-white/[0.1] p-8 flex flex-col items-center justify-center text-center h-full">
        <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center mb-3">
          <FileText className="w-5 h-5 text-[#C4B5FD]" />
        </div>
        <h3 className="text-sm font-semibold text-white">AI Mentor Live Evaluation Panel</h3>
        <p className="text-xs text-[#A1A1B5] max-w-sm mt-1.5 leading-relaxed">
          Select Dance, Vocal, Rap, or Combined Idol Stage, press{' '}
          <strong className="text-white">Start Live Performance Take</strong>, perform in front of
          your camera/microphone, and finish your take to receive a grounded evaluation report.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-[#121218] border border-[#C4B5FD]/35 p-6 space-y-4">
      <div>
        <span className="text-[10px] uppercase tracking-[0.2em] text-[#C4B5FD] font-semibold">
          Verified Mentor Assessment
        </span>
        <h3 className="text-lg font-bold text-white mt-1">{report.title}</h3>
        <p className="text-[11px] text-[#8E8EA4] mt-1 italic">{report.dataTransparencyNotice}</p>
      </div>

      {report.measurableTelemetryBreakdown?.length > 0 && (
        <div className="p-3.5 rounded-xl bg-[#4C1D95]/20 border border-[#C4B5FD]/25">
          <p className="text-xs font-semibold text-[#C4B5FD] mb-1.5">
            Measured Telemetry Breakdown
          </p>
          <ul className="space-y-1 text-xs text-white">
            {report.measurableTelemetryBreakdown.map((m, i) => (
              <li key={i}>▪ {m}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="p-3.5 rounded-xl bg-[#09090D] border border-white/10">
        <p className="text-xs font-semibold text-emerald-300 mb-1.5">Demonstrated Strengths</p>
        <ul className="space-y-1 text-xs text-[#E4E4EC]">
          {report.strengths?.map((s, i) => (
            <li key={i}>• {s}</li>
          ))}
        </ul>
      </div>

      <div className="p-3.5 rounded-xl bg-[#09090D] border border-white/10">
        <p className="text-xs font-semibold text-[#C4B5FD] mb-1.5">Priority Refinement Areas</p>
        <ul className="space-y-1 text-xs text-[#E4E4EC]">
          {report.improvementAreas?.map((s, i) => (
            <li key={i}>• {s}</li>
          ))}
        </ul>
      </div>

      <div className="p-3.5 rounded-xl bg-[#09090D] border border-white/10">
        <p className="text-xs font-semibold text-white mb-1.5">Prescribed Practice Drills</p>
        <ul className="space-y-1 text-xs text-[#A1A1B5]">
          {report.recommendedDrills?.map((d, i) => (
            <li key={i}>→ {d}</li>
          ))}
        </ul>
      </div>

      <p className="text-xs text-[#E4E4EC] leading-relaxed pt-2 border-t border-white/10">
        {report.readinessSummary}
      </p>
    </div>
  );
}

function PerformanceVaultView({ user, vaultItems, showToast }) {
  const [filterDept, setFilterDept] = useState('all');

  const filtered = vaultItems.filter((item) =>
    filterDept === 'all' ? true : item.department === filterDept
  );

  const handleDelete = async (id) => {
    if (!user) return;
    await deleteDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'vault', id));
    showToast('Recording removed from Performance Vault.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.22em] text-[#C4B5FD]">
            <Lock className="w-3.5 h-3.5" />
            <span>Encrypted Private Archive</span>
          </div>
          <h1 className="text-2xl font-bold text-white mt-1">Performance Vault</h1>
        </div>

        <div className="flex flex-wrap gap-2">
          {['all', 'dance', 'vocal', 'rap', 'mock_audition'].map((f) => (
            <button
              key={f}
              onClick={() => setFilterDept(f)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border capitalize ${
                filterDept === f
                  ? 'bg-[#4C1D95]/45 border-[#C4B5FD]/50 text-white'
                  : 'bg-[#121218] border-white/10 text-[#A1A1B5]'
              }`}
            >
              {f.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#121218] border border-white/[0.1] p-10 text-center">
          <FolderLock className="w-8 h-8 text-[#C4B5FD] mx-auto mb-2.5" />
          <h3 className="text-sm font-semibold text-white">No Archived Evaluations Yet</h3>
          <p className="text-xs text-[#A1A1B5] max-w-md mx-auto mt-1">
            Complete a session in the <strong>Live AI Eval Studio</strong> or{' '}
            <strong>Mock Audition Slate</strong> to automatically archive your evaluation reports
            here.
          </p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl bg-[#121218] border border-white/[0.11] p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#4C1D95]/45 text-[#C4B5FD]">
                    {String(item.department || '').replace('_', ' ')}
                  </span>
                  <span className="text-[11px] text-[#8E8EA4]">
                    {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : 'Recent'}
                  </span>
                </div>
                <h3 className="text-base font-bold text-white">{item.title}</h3>
                <p className="text-[11px] text-[#8E8EA4]">{item.mediaFileName}</p>
                <p className="text-xs text-[#E4E4EC] leading-relaxed">
                  {item.aiReport?.readinessSummary}
                </p>
              </div>

              <div className="pt-3 border-t border-white/10 flex items-center justify-between">
                <span className="text-[10px] text-emerald-300 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> Private to Trainee
                </span>
                <button
                  onClick={() => handleDelete(item.id)}
                  className="inline-flex items-center gap-1 text-xs text-[#A1A1B5] hover:text-red-300"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// MODULE 6: PERSONAL DEVELOPMENT (FITNESS LAB, GLOWUP, KOREAN, STAGE PRESENCE)
// ============================================================================
function FitnessLabView({ profile, onConsultFitnessMentor }) {
  const [hydrationGlasses, setHydrationGlasses] = useState(4);
  const [activeZone, setActiveZone] = useState('1. Warm-Up Studio');

  const zones = [
    {
      title: '1. Warm-Up Studio',
      duration: '10 mins',
      desc: 'Joint circles, dynamic hip/shoulder openers, and gradual pulse elevation before choreography.',
    },
    {
      title: '2. Mobility Lab',
      duration: '15 mins',
      desc: 'Thoracic spine rotation, ankle dorsiflexion, and hamstring active control for clean lines.',
    },
    {
      title: '3. Strength Foundation',
      duration: '20 mins',
      desc: 'Bodyweight core anti-rotation, glute stabilization, and scapular control for injury resilience.',
    },
    {
      title: '4. Dance Conditioning',
      duration: '18 mins',
      desc: '4-minute performance stamina intervals simulating singing while executing full-out choreography.',
    },
    {
      title: '5. Balance & Coordination',
      duration: '12 mins',
      desc: 'Single-leg stability holds, spotting drills, and rapid weight-transfer footwork.',
    },
    {
      title: '6. Posture & Alignment',
      duration: '10 mins',
      desc: 'Neutral ribcage stacking over pelvis to protect lower back and free diaphragmatic breathing.',
    },
    {
      title: '7. Recovery Room & Cool-Down',
      duration: '12 mins',
      desc: 'Parasympathetic down-regulation breathing, calf/hip release, and mandatory rest day guidance.',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-[#C4B5FD]">
            Performer Stamina & Injury Prevention
          </p>
          <h1 className="text-2xl font-bold text-white mt-1">Trainee Fitness Lab</h1>
          <p className="text-xs text-[#A1A1B5] mt-1">
            Functional physical readiness for {profile.displayName}. Zero body-shape ratings, zero
            extreme diets, and built-in recovery protection.
          </p>
        </div>

        <button
          onClick={onConsultFitnessMentor}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] text-xs font-semibold hover:bg-white transition shrink-0"
        >
          <HeartPulse className="w-4 h-4" /> Ask Coach Ara (AI Fitness Mentor)
        </button>
      </div>

      {/* Hydration & Rest Tracker */}
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#121218] border border-white/[0.11] p-5 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-white">Daily Hydration Tracker</p>
            <p className="text-[11px] text-[#8E8EA4] mt-0.5">
              Supports vocal fold lubrication and muscular recovery ({hydrationGlasses}/8 glasses)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setHydrationGlasses((g) => Math.max(0, g - 1))}
              className="w-8 h-8 rounded-lg bg-[#09090D] border border-white/15 text-xs text-white"
            >
              -
            </button>
            <span className="text-sm font-bold text-[#C4B5FD] w-8 text-center">
              {hydrationGlasses}
            </span>
            <button
              onClick={() => setHydrationGlasses((g) => Math.min(12, g + 1))}
              className="w-8 h-8 rounded-lg bg-[#4C1D95]/50 border border-[#C4B5FD]/40 text-xs text-white"
            >
              +
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-[#121218] border border-white/[0.11] p-5">
          <p className="text-xs font-semibold text-emerald-300">Safe Conditioning Policy</p>
          <p className="text-[11px] text-[#A1A1B5] mt-1 leading-relaxed">
            If you experience sharp joint pain, dizziness, or vocal hoarseness, stop immediately
            and switch to the Recovery Room protocol.
          </p>
        </div>
      </div>

      {/* Conditioning Modules Grid */}
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {zones.map((z) => (
          <div
            key={z.title}
            onClick={() => setActiveZone(z.title)}
            className={`rounded-2xl border p-5 cursor-pointer transition ${
              activeZone === z.title
                ? 'bg-[#4C1D95]/25 border-[#C4B5FD]/45'
                : 'bg-[#121218] border-white/[0.11] hover:border-white/25'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white">{z.title}</span>
              <span className="text-[10px] px-2 py-0.5 rounded bg-white/10 text-[#C4B5FD]">
                {z.duration}
              </span>
            </div>
            <p className="text-xs text-[#A1A1B5] mt-2 leading-relaxed">{z.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function GlowupStudioView({ onConsultGlowupMentor }) {
  const sections = [
    {
      title: '1. Skincare Studio',
      points: [
        'Post-rehearsal sweat cleansing & barrier hydration',
        'Identifying dry, oily, or combination skin needs',
        'Daily broad-spectrum SPF protection & pillowcase hygiene',
      ],
    },
    {
      title: '2. Makeup Academy',
      points: [
        'Clean audition-ready natural complexion vs. stage lighting contrast',
        'Brush sanitization & non-comedogenic product removal',
        'Camera-angle lash & brow framing without heavy masking',
      ],
    },
    {
      title: '3. Hair Studio',
      points: [
        'Heat-protectant protocols before stage styling tools',
        'Scalp health after heavy sweat sessions',
        'Performance-secure hairstyles that stay out of eyes during turns',
      ],
    },
    {
      title: '4. Personal Styling',
      points: [
        'Audition attire that highlights clean dance silhouettes',
        'Color palette coordination & movement-friendly fabrics',
        'Concept exploration without overspending',
      ],
    },
    {
      title: '5. Confidence & Communication',
      points: [
        'Steady camera eye-line & posture during self-introductions',
        'Clear vocal projection in Q&A interviews',
        'Managing pre-audition nerves through structured breathing',
      ],
    },
    {
      title: '6. Personal Development',
      points: [
        'Time-blocking school/work alongside trainee rehearsals',
        'Punctuality, studio etiquette & constructive feedback reception',
        'Building intrinsic self-confidence independent of external comparison',
      ],
    },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-[#C4B5FD]">
            Artist Presentation & Poise
          </p>
          <h1 className="text-2xl font-bold text-white mt-1">Glowup Studio</h1>
          <p className="text-xs text-[#A1A1B5] mt-1">
            Practical grooming, stage styling, hygiene, and communication education—never
            attractiveness ratings or unrealistic beauty standards.
          </p>
        </div>

        <button
          onClick={onConsultGlowupMentor}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] text-xs font-semibold hover:bg-white transition shrink-0"
        >
          <Wand2 className="w-4 h-4" /> Ask Mentor Sora (AI Glowup Mentor)
        </button>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {sections.map((sec) => (
          <div
            key={sec.title}
            className="rounded-2xl bg-[#121218] border border-white/[0.11] p-5 space-y-3"
          >
            <h3 className="text-sm font-bold text-white">{sec.title}</h3>
            <ul className="space-y-1.5 text-xs text-[#A1A1B5]">
              {sec.points.map((pt, idx) => (
                <li key={idx}>• {pt}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function KoreanAcademyView({ profile }) {
  const [level, setLevel] = useState('beginner');
  const [pronunciationPhrase, setPronunciationPhrase] = useState('');
  const [coachNote, setCoachNote] = useState('');
  const [checking, setChecking] = useState(false);

  const lessons = KOREAN_CURRICULUM[level] || KOREAN_CURRICULUM.beginner;

  const analyzeKoreanLyric = async () => {
    if (!pronunciationPhrase.trim()) return;
    setChecking(true);
    try {
      const res = await callGeminiMentor({
        systemPrompt:
          'You are the IDOL ACADEMY Korean Language & Lyric Diction Coach. Break down Korean lyrics or audition lines into Hangul syllables, accurate revised romanization, batchim liaison rules, and vocal vowel-shaping tips.',
        userPrompt: `Trainee ${profile.displayName} wants a singing/rap pronunciation breakdown for: "${pronunciationPhrase}"`,
      });
      setCoachNote(res);
    } catch (err) {
      setCoachNote(err.message || 'Could not analyze phrase right now.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-[#C4B5FD]">
            Hangul · Lyric Diction · Audition Korean
          </p>
          <h1 className="text-2xl font-bold text-white mt-1">Korean Language Academy</h1>
        </div>

        <div className="flex rounded-xl bg-[#121218] border border-white/10 p-1">
          {['beginner', 'intermediate', 'advanced'].map((lvl) => (
            <button
              key={lvl}
              onClick={() => setLevel(lvl)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                level === lvl ? 'bg-[#4C1D95] text-white' : 'text-[#A1A1B5]'
              }`}
            >
              {lvl}
            </button>
          ))}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {lessons.map((item) => (
          <div
            key={item.title}
            className="rounded-2xl bg-[#121218] border border-white/[0.11] p-5 space-y-2"
          >
            <h3 className="text-sm font-bold text-white">{item.title}</h3>
            <p className="text-base font-semibold text-[#C4B5FD]">{item.korean}</p>
            <p className="text-xs text-[#8E8EA4] italic">{item.romanization}</p>
            <p className="text-xs text-[#E4E4EC] leading-relaxed pt-1">{item.note}</p>
          </div>
        ))}
      </div>

      {/* Interactive Korean Lyric & Audition Line Breakdown */}
      <div className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 space-y-4">
        <h2 className="text-base font-bold text-white">
          Korean Lyric & Audition Line Pronunciation Analyzer
        </h2>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={pronunciationPhrase}
            onChange={(e) => setPronunciationPhrase(e.target.value)}
            placeholder="Paste any Korean lyric line or audition greeting (e.g., 빛나는 별처럼 무대 위에 서겠습니다)..."
            className="flex-1 rounded-xl bg-[#09090D] border border-white/15 px-4 py-2.5 text-xs text-white focus:border-[#C4B5FD] focus:outline-none"
          />
          <button
            onClick={analyzeKoreanLyric}
            disabled={checking || !pronunciationPhrase.trim()}
            className="px-5 py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] font-semibold text-xs hover:bg-white transition disabled:opacity-40"
          >
            {checking ? 'Analyzing Diction...' : 'Break Down Diction'}
          </button>
        </div>

        {coachNote && (
          <div className="p-4 rounded-xl bg-[#09090D] border border-white/10 text-xs text-[#E4E4EC] whitespace-pre-wrap leading-relaxed">
            {coachNote}
          </div>
        )}
      </div>
    </div>
  );
}

function StagePresenceLabView({ profile, enrollments, onConsultMentor, showToast }) {
  const [selectedCoachKey, setSelectedCoachKey] = useState('dance');
  const [sessionTopic, setSessionTopic] = useState('Camera Eye-Contact & Ending Fairy Poise');
  const [sessionActive, setSessionActive] = useState(false);
  const [cameraMirrorOn, setCameraMirrorOn] = useState(false);
  const [sessionMessages, setSessionMessages] = useState([]);
  const [traineeInput, setTraineeInput] = useState('');
  const [coachThinking, setCoachThinking] = useState(false);
  const [camError, setCamError] = useState('');

  const mirrorVideoRef = useRef(null);
  const mirrorStreamRef = useRef(null);

  const stageMentors = [
    {
      key: 'dance',
      title: 'Director Seo · Stage Movement & Camera Angles',
      focus: 'Body lines, camera tally-light transitions, charisma & ending pose control',
    },
    {
      key: 'acting',
      title: 'Director Yoon · Facial Expression & Emotional Storytelling',
      focus: 'Micro-expressions, lyric emotional shifts, dramatic gaze & screen presence',
    },
    {
      key: 'vocal',
      title: 'Coach Min · Live Vocal Expression & Mic Presence',
      focus: 'Breath poise, emotional phrasing & handheld mic posture while singing',
    },
    {
      key: 'rap',
      title: 'Producer J-One · Crowd Command & Rap Delivery Attitude',
      focus: 'Rhythmic swagger, posture grounding, emphasis & stage authority',
    },
  ];

  useEffect(() => {
    return () => {
      mirrorStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const toggleLivePracticeMirror = async () => {
    setCamError('');
    if (cameraMirrorOn) {
      mirrorStreamRef.current?.getTracks().forEach((t) => t.stop());
      mirrorStreamRef.current = null;
      setCameraMirrorOn(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      mirrorStreamRef.current = stream;
      setCameraMirrorOn(true);
      setTimeout(() => {
        if (mirrorVideoRef.current) {
          mirrorVideoRef.current.srcObject = stream;
          mirrorVideoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setCamError('Camera permission unavailable. You can still run the 1-on-1 coaching session via text or snapshot.');
    }
  };

  const captureFrameForCoach = () => {
    if (!mirrorVideoRef.current || mirrorVideoRef.current.readyState < 2) return null;
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 360;
    c.getContext('2d').drawImage(mirrorVideoRef.current, 0, 0, 480, 360);
    return c.toDataURL('image/jpeg', 0.78);
  };

  const startOneOnOneSession = async () => {
    setSessionActive(true);
    setCoachThinking(true);
    const mentor = MENTORS[selectedCoachKey] || MENTORS.dance;
    try {
      const openingPrompt = `You are leading an exclusive LIVE 1-ON-1 STAGE PRESENCE COACHING SESSION with trainee ${
        profile?.displayName || 'Trainee'
      }.
Session Focus Topic: "${sessionTopic}".
Greet the trainee personally as ${mentor.name}, set a clear 3-step live exercise they should perform right now in front of their camera/mirror (with exact counts or cues), and ask them to report back or capture a frame check when ready. Keep it focused, interactive, and encouraging.`;

      const reply = await callGeminiMentor({
        systemPrompt: mentor.systemPrompt,
        userPrompt: openingPrompt,
      });

      setSessionMessages([{ role: 'mentor', text: reply, ts: Date.now() }]);
    } catch (err) {
      showToast?.(err?.message || 'Could not start 1-on-1 session.', 'error');
    } finally {
      setCoachThinking(false);
    }
  };

  const sendOneOnOneTurn = async (includeCameraCheck = false) => {
    const textToSend =
      traineeInput.trim() ||
      (includeCameraCheck
        ? 'Check my current camera posture, facial expression, and framing for this stage cue.'
        : '');
    if (!textToSend || coachThinking) return;

    const snapshotDataUrl = includeCameraCheck ? captureFrameForCoach() : null;
    const userMsg = {
      role: 'user',
      text: textToSend,
      snapshot: snapshotDataUrl,
      ts: Date.now(),
    };
    const nextHistory = [...sessionMessages, userMsg];
    setSessionMessages(nextHistory);
    setTraineeInput('');
    setCoachThinking(true);

    const mentor = MENTORS[selectedCoachKey] || MENTORS.dance;
    try {
      const conversationContext = nextHistory
        .slice(-6)
        .map((m) => `${m.role === 'mentor' ? mentor.name : profile?.displayName || 'Trainee'}: ${m.text}`)
        .join('\n\n');

      const inlineAttachments = [];
      if (snapshotDataUrl) {
        const b64 = snapshotDataUrl.split(',')[1];
        if (b64) inlineAttachments.push({ mimeType: 'image/jpeg', data: b64 });
      }

      const reply = await callGeminiMentor({
        systemPrompt: mentor.systemPrompt,
        userPrompt: `LIVE 1-ON-1 STAGE PRESENCE SESSION (Topic: ${sessionTopic})
Recent Session Dialogue:
${conversationContext}

${
  snapshotDataUrl
    ? 'The trainee just sent a live camera frame check. Critique their visible posture, eye-line, facial expression clarity, and camera framing honestly, then give the next micro-adjustment.'
    : 'Respond directly as their 1-on-1 private stage coach with immediate corrective feedback and the next live prompt.'
}`,
        inlineAttachments,
      });

      setSessionMessages([...nextHistory, { role: 'mentor', text: reply, ts: Date.now() }]);
    } catch (err) {
      showToast?.(err?.message || 'Coach response failed.', 'error');
    } finally {
      setCoachThinking(false);
    }
  };

  const drills = [
    {
      title: '1. Camera Lens Locking & Tally-Light Transitions',
      desc: 'Practice shifting gaze smoothly between wide stage focus and direct close-up lens connection without losing choreography alignment.',
      mentor: 'dance',
    },
    {
      title: '2. Dynamic Facial Expression Mapping',
      desc: 'Map distinct emotional shifts across intro, verse, pre-chorus tension, and chorus release rather than holding a static expression.',
      mentor: 'acting',
    },
    {
      title: '3. Lyric Storytelling & Vocal Nuance',
      desc: 'Deliver key emotional anchor words with intentional breath texture and posture shift.',
      mentor: 'vocal',
    },
    {
      title: '4. Commanding Mic & Crowd Cadence',
      desc: 'Use intentional pauses, posture grounding, and rhythmic emphasis during rap verses.',
      mentor: 'rap',
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] uppercase tracking-[0.22em] text-[#C4B5FD]">
          Complete Performer Integration
        </p>
        <h1 className="text-2xl font-bold text-white mt-1">Stage Presence Lab</h1>
        <p className="text-xs text-[#A1A1B5] mt-1">
          Bridges Dance, Vocal, Rap, and Acting into cohesive live performance artistry with private 1-on-1 mentor coaching.
        </p>
      </div>

      {/* DEDICATED 1-ON-1 PRIVATE STAGE PRESENCE COACHING ROOM */}
      <div className="rounded-2xl bg-[#121218] border border-[#C4B5FD]/35 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-[#C4B5FD] font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Private 1-on-1 Coaching Room</span>
            </div>
            <h2 className="text-lg font-bold text-white mt-1">
              1-on-1 Live Stage Presence Session
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleLivePracticeMirror}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition ${
                cameraMirrorOn
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#09090D] border-white/15 text-white hover:border-[#C4B5FD]/40'
              }`}
            >
              <Video className="w-3.5 h-3.5 text-[#C4B5FD]" />
              {cameraMirrorOn ? 'Practice Cam Active' : 'Enable Practice Cam'}
            </button>

            <button
              type="button"
              onClick={startOneOnOneSession}
              disabled={coachThinking}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#C4B5FD] text-[#09090D] font-bold text-xs hover:bg-white transition disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {sessionActive ? 'Restart 1-on-1 Session' : 'Start 1-on-1 Session'}
            </button>
          </div>
        </div>

        {/* Mentor & Focus Selector */}
        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1.5">
              Select 1-on-1 Stage Coach
            </label>
            <select
              value={selectedCoachKey}
              onChange={(e) => setSelectedCoachKey(e.target.value)}
              className="w-full rounded-xl bg-[#09090D] border border-white/15 px-3.5 py-2.5 text-xs text-white"
            >
              {stageMentors.map((sm) => (
                <option key={sm.key} value={sm.key}>
                  {sm.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1.5">
              1-on-1 Session Drill Focus
            </label>
            <select
              value={sessionTopic}
              onChange={(e) => setSessionTopic(e.target.value)}
              className="w-full rounded-xl bg-[#09090D] border border-white/15 px-3.5 py-2.5 text-xs text-white"
            >
              <option>Camera Eye-Contact & Ending Fairy Poise</option>
              <option>Concept Shift: Fierce Charisma vs. Bright Youthful Energy</option>
              <option>Emotional Lyric Storytelling & Micro-Expressions</option>
              <option>Audition Room Entrance, Slate & Commanding Stance</option>
              <option>Live Singing/Rapping Posture & Mic Control</option>
            </select>
          </div>
        </div>

        {camError && (
          <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-500/35 text-xs text-amber-200">
            {camError}
          </div>
        )}

        {/* Interactive 1-on-1 Split Stage (Live Mirror + Direct Mentor Dialogue) */}
        <div className="grid lg:grid-cols-12 gap-5">
          {cameraMirrorOn && (
            <div className="lg:col-span-5 rounded-2xl bg-[#09090D] border border-white/10 p-3 flex flex-col justify-between space-y-3">
              <div className="relative rounded-xl overflow-hidden bg-black aspect-video">
                <video
                  ref={mirrorVideoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
                <span className="absolute top-2 left-2 px-2.5 py-1 rounded-full bg-black/75 text-[10px] font-semibold text-[#C4B5FD]">
                  1-ON-1 LIVE MIRROR
                </span>
              </div>
              <button
                type="button"
                onClick={() => sendOneOnOneTurn(true)}
                disabled={coachThinking}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#4C1D95]/60 border border-[#C4B5FD]/40 text-xs font-semibold text-white hover:bg-[#4C1D95] transition disabled:opacity-50"
              >
                <Camera className="w-4 h-4 text-[#C4B5FD]" /> Send Live Pose/Expression Check to Coach
              </button>
            </div>
          )}

          <div
            className={`${
              cameraMirrorOn ? 'lg:col-span-7' : 'lg:col-span-12'
            } rounded-2xl bg-[#09090D] border border-white/10 flex flex-col h-[340px]`}
          >
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {sessionMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-6">
                  <Bot className="w-8 h-8 text-[#C4B5FD] mb-2" />
                  <p className="text-sm font-semibold text-white">
                    Ready for Your Private 1-on-1 Stage Coaching
                  </p>
                  <p className="text-xs text-[#8E8EA4] max-w-md mt-1">
                    Click <strong className="text-white">Start 1-on-1 Session</strong> above to begin
                    a real-time guided rehearsal with your selected director, optionally with your
                    live practice camera active.
                  </p>
                </div>
              ) : (
                sessionMessages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                        m.role === 'user'
                          ? 'bg-[#4C1D95]/60 border border-[#C4B5FD]/35 text-white'
                          : 'bg-[#121218] border border-white/10 text-[#E4E4EC]'
                      }`}
                    >
                      {m.snapshot && (
                        <img
                          src={m.snapshot}
                          alt="Pose check"
                          className="w-36 h-24 object-cover rounded-lg mb-2 border border-white/15"
                        />
                      )}
                      {m.text}
                    </div>
                  </div>
                ))
              )}

              {coachThinking && (
                <div className="flex items-center gap-2 text-xs text-[#C4B5FD]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Coach is observing and preparing your next cue...</span>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendOneOnOneTurn(false);
              }}
              className="p-3 border-t border-white/10 flex gap-2"
            >
              <input
                type="text"
                value={traineeInput}
                onChange={(e) => setTraineeInput(e.target.value)}
                placeholder="Respond to your 1-on-1 coach (e.g., 'Done! How do I make my chorus transition sharper?')..."
                className="flex-1 rounded-xl bg-[#121218] border border-white/15 px-3.5 py-2 text-xs text-white focus:border-[#C4B5FD] focus:outline-none"
              />
              <button
                type="submit"
                disabled={coachThinking || !traineeInput.trim()}
                className="px-4 py-2 rounded-xl bg-[#C4B5FD] text-[#09090D] font-bold text-xs hover:bg-white transition disabled:opacity-40 inline-flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" /> Reply
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Stage Presence Core Drills */}
      <div className="grid md:grid-cols-2 gap-4">
        {drills.map((d) => (
          <div
            key={d.title}
            className="rounded-2xl bg-[#121218] border border-white/[0.11] p-6 flex flex-col justify-between space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold text-white">{d.title}</h3>
              <p className="text-xs text-[#A1A1B5] mt-2 leading-relaxed">{d.desc}</p>
            </div>
            <button
              onClick={() => onConsultMentor(d.mentor)}
              className="self-start inline-flex items-center gap-1.5 text-xs font-semibold text-[#C4B5FD] hover:text-white"
            >
              Open Full {MENTORS[d.mentor].name.split('·')[0]} Thread <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// MODULE 7: AUDITION RADAR & EXPORTABLE TRAINEE PORTFOLIO
// ============================================================================
function AuditionRadarView({ profile, enrollments }) {
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [matching, setMatching] = useState(false);
  const [aiMatches, setAiMatches] = useState(null);

  const filteredAuditions = VERIFIED_AUDITIONS.filter((a) =>
    categoryFilter === 'All' ? true : a.category === categoryFilter
  );

  const runAiAuditionMatch = async () => {
    setMatching(true);
    try {
      const schema = {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            company: { type: 'STRING' },
            fitScoreLabel: { type: 'STRING' },
            reasoning: { type: 'STRING' },
            preparationTip: { type: 'STRING' },
          },
          required: ['company', 'fitScoreLabel', 'reasoning', 'preparationTip'],
        },
      };

      const activeDepts = Object.values(enrollments)
        .filter((e) => e.isActive)
        .map((e) => `${DEPARTMENTS[e.department]?.shortTitle} (Stage ${e.stageId})`)
        .join(', ');

      const res = await callGeminiMentor({
        systemPrompt: `You are the IDOL ACADEMY Audition Intelligence Advisor. Analyze the trainee's profile against real verified K-pop agency audition portals.
STRICT RULES:
- Never guarantee selection, acceptance, or callbacks.
- Explain clearly WHY each audition matches their age/birth year (${profile.birthYear}), location (${profile.country}), and active department strengths (${activeDepts}).`,
        userPrompt: `Match trainee ${profile.displayName} (Birth Year: ${profile.birthYear}, Country: ${profile.country}, Active Departments: ${activeDepts}, Goals: ${profile.goals?.join(', ')}) against these verified opportunities: ${JSON.stringify(
          VERIFIED_AUDITIONS.map((a) => ({
            company: a.company,
            title: a.title,
            category: a.category,
            ageReq: a.ageReq,
            eligibility: a.eligibility,
          }))
        )}. Return the top 4 most suitable matches.`,
        jsonSchema: schema,
      });

      setAiMatches(res);
    } catch {
      setAiMatches([]);
    } finally {
      setMatching(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-[#C4B5FD]">
            Global K-Pop Audition Centre
          </p>
          <h1 className="text-2xl font-bold text-white mt-1">Audition Radar</h1>
          <p className="text-xs text-[#A1A1B5] mt-1">
            Verified official agency audition portals with source transparency. Always verify final
            dates directly on the agency's official link before applying.
          </p>
        </div>

        <button
          onClick={runAiAuditionMatch}
          disabled={matching}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] text-xs font-semibold hover:bg-white transition shrink-0"
        >
          {matching ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> Matching Profile...
            </>
          ) : (
            <>
              <Radar className="w-4 h-4" /> Run AI Audition Eligibility Match
            </>
          )}
        </button>
      </div>

      {/* AI Match Recommendations */}
      {aiMatches && aiMatches.length > 0 && (
        <div className="rounded-2xl bg-[#4C1D95]/20 border border-[#C4B5FD]/35 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">
              AI Audition Match Analysis for {profile.displayName}
            </h2>
            <span className="text-[10px] text-[#C4B5FD]">
              Advisory Only · No Acceptance Guaranteed
            </span>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            {aiMatches.map((m, idx) => (
              <div key={idx} className="p-4 rounded-xl bg-[#09090D]/90 border border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white">{m.company}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-[#C4B5FD]/20 text-[#C4B5FD] font-semibold">
                    {m.fitScoreLabel}
                  </span>
                </div>
                <p className="text-xs text-[#E4E4EC] leading-relaxed">{m.reasoning}</p>
                <p className="text-[11px] text-[#C4B5FD]">Prep Focus: {m.preparationTip}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap gap-2">
        {['All', 'Permanent Online Recruitment', 'Online Audition'].map((cat) => (
          <button
            key={cat}
            onClick={() => setCategoryFilter(cat)}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition ${
              categoryFilter === cat
                ? 'bg-[#4C1D95]/45 border-[#C4B5FD]/50 text-white'
                : 'bg-[#121218] border-white/10 text-[#A1A1B5]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Verified Audition Listings */}
      <div className="grid md:grid-cols-2 gap-4">
        {filteredAuditions.map((aud) => (
          <div
            key={aud.id}
            className="rounded-2xl bg-[#121218] border border-white/[0.11] p-5 flex flex-col justify-between space-y-4"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#C4B5FD] uppercase tracking-wider">
                  {aud.company}
                </span>
                <span
                  className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full ${
                    aud.status === 'Open'
                      ? 'bg-emerald-950/60 border border-emerald-500/35 text-emerald-300'
                      : 'bg-amber-950/60 border border-amber-500/35 text-amber-300'
                  }`}
                >
                  {aud.status}
                </span>
              </div>

              <h3 className="text-base font-semibold text-white">{aud.title}</h3>
              <p className="text-[11px] text-[#8E8EA4]">{aud.category}</p>

              <div className="pt-2 space-y-1 text-xs text-[#A1A1B5]">
                <p>
                  <strong className="text-white">Eligibility:</strong> {aud.eligibility}
                </p>
                <p>
                  <strong className="text-white">Age Range:</strong> {aud.ageReq}
                </p>
                <p>
                  <strong className="text-white">Location / Method:</strong> {aud.location} ·{' '}
                  {aud.method}
                </p>
                <p>
                  <strong className="text-white">Window:</strong> {aud.openingDate} → {aud.deadline}
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2">
              <span className="text-[10px] text-[#8E8EA4]">
                Verified: {aud.lastVerified} ({aud.source})
              </span>
              <a
                href={aud.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white/[0.07] border border-white/15 text-xs font-semibold text-white hover:border-[#C4B5FD]/50 transition"
              >
                Official Portal <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function TraineePortfolioView({ profile, enrollments, vaultItems, assignments }) {
  const [bio, setBio] = useState(
    `Dedicated K-pop trainee focusing on disciplined vocal stability, clean choreography execution, and bilingual stage storytelling.`
  );
  const [includeVaultLogs, setIncludeVaultLogs] = useState(true);

  const activeDepts = Object.values(enrollments).filter((e) => e.isActive);
  const completedTasks = assignments.filter((a) => a.completed).length;

  const handleExportPortfolioHtml = () => {
    const htmlContent = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<title>${profile.displayName} — IDOL ACADEMY Trainee Portfolio</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #09090D; color: #F4F4F6; padding: 40px; max-width: 820px; margin: auto; }
  .card { background: #121218; border: 1px solid #2A2A38; border-radius: 16px; padding: 24px; margin-bottom: 20px; }
  h1 { margin: 0 0 6px; font-size: 28px; }
  .sub { color: #C4B5FD; font-size: 13px; letter-spacing: 0.12em; text-transform: uppercase; }
  .pill { display: inline-block; background: #4C1D95; color: #fff; padding: 4px 10px; border-radius: 999px; font-size: 12px; margin-right: 6px; }
</style>
</head>
<body>
  <div class="card">
    <div class="sub">IDOL ACADEMY · OFFICIAL TRAINEE PORTFOLIO</div>
    <h1>${profile.displayName} (@${profile.username})</h1>
    <p>Region: ${profile.country} · Languages: ${profile.preferredLanguage} · Birth Year: ${profile.birthYear}</p>
    <p>${bio}</p>
  </div>
  <div class="card">
    <h2>Department Training Levels</h2>
    ${activeDepts
      .map(
        (d) =>
          `<p><strong>${DEPARTMENTS[d.department]?.title}:</strong> ${
            STAGES.find((s) => s.id === d.stageId)?.label
          } (${d.completedModules?.length || 0}/${DEPARTMENTS[d.department]?.modules.length} modules completed)</p>`
      )
      .join('')}
  </div>
  <div class="card">
    <h2>Training Discipline Summary</h2>
    <p>Completed Weekly Assignments: ${completedTasks} · Archived Evaluations: ${vaultItems.length}</p>
  </div>
</body>
</html>`;

    const blob = new Blob([htmlContent], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${profile.username}-idol-academy-portfolio.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-[#C4B5FD]">
            Audition Presentation Dossier
          </p>
          <h1 className="text-2xl font-bold text-white mt-1">Personal Trainee Portfolio</h1>
        </div>
        <button
          onClick={handleExportPortfolioHtml}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] text-xs font-semibold hover:bg-white transition"
        >
          <Download className="w-4 h-4" /> Export Audition Portfolio (HTML)
        </button>
      </div>

      <div className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/10">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-[#4C1D95]/40 border border-[#C4B5FD]/40 flex items-center justify-center text-xl font-bold text-[#C4B5FD] overflow-hidden">
              {profile.avatarUrl ? (
                <img src={profile.avatarUrl} alt={profile.displayName} className="w-full h-full object-cover" />
              ) : (
                profile.displayName.slice(0, 2).toUpperCase()
              )}
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">{profile.displayName}</h2>
              <p className="text-xs text-[#C4B5FD]">
                @{profile.username} · {profile.country} · {profile.preferredLanguage}
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#A1A1B5] cursor-pointer">
            <input
              type="checkbox"
              checked={includeVaultLogs}
              onChange={(e) => setIncludeVaultLogs(e.target.checked)}
              className="rounded border-white/20 bg-[#09090D]"
            />
            <span>Include Recent Assessment Summaries</span>
          </label>
        </div>

        <div>
          <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1.5">
            Artist Statement / Audition Bio (Editable)
          </label>
          <textarea
            rows={3}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            className="w-full rounded-xl bg-[#09090D] border border-white/15 p-3.5 text-xs text-white focus:border-[#C4B5FD] focus:outline-none"
          />
        </div>

        <div>
          <h3 className="text-sm font-semibold text-white mb-3">Active Department Standings</h3>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {activeDepts.map((d) => {
              const meta = DEPARTMENTS[d.department];
              const stage = STAGES.find((s) => s.id === d.stageId);
              return (
                <div key={d.department} className="p-4 rounded-xl bg-[#09090D] border border-white/10">
                  <p className="text-xs font-semibold text-white">{meta?.title}</p>
                  <p className="text-xs text-[#C4B5FD] mt-1">{stage?.label}</p>
                  <p className="text-[11px] text-[#8E8EA4] mt-1">
                    {d.completedModules?.length || 0} / {meta?.modules.length} Curriculum Modules
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {includeVaultLogs && vaultItems.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-white mb-3">Selected Assessment Logs</h3>
            <div className="space-y-2">
              {vaultItems.slice(0, 3).map((v) => (
                <div key={v.id} className="p-3.5 rounded-xl bg-[#09090D] border border-white/10">
                  <p className="text-xs font-semibold text-white">{v.title}</p>
                  <p className="text-[11px] text-[#A1A1B5] mt-1">
                    {v.aiReport?.readinessSummary}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// MODULE 8: TRAINING CALENDAR, COLLABORATION STUDIO & PROFILE EDITOR
// ============================================================================
function TrainingCalendarView({ profile, assignments }) {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const practiceDays = profile.availableDays || ['Mon', 'Wed', 'Fri', 'Sat'];

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] uppercase tracking-[0.22em] text-[#C4B5FD]">
          Weekly Rhythm & Recovery
        </p>
        <h1 className="text-2xl font-bold text-white mt-1">Training Calendar</h1>
        <p className="text-xs text-[#A1A1B5] mt-1">
          Scheduled practice days ({profile.weeklyHours} hrs/week) balanced with mandatory rest
          days.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-7 gap-3">
        {days.map((day) => {
          const isPractice = practiceDays.includes(day);
          return (
            <div
              key={day}
              className={`rounded-2xl border p-4 min-h-[210px] flex flex-col justify-between ${
                isPractice
                  ? 'bg-[#121218] border-[#C4B5FD]/30'
                  : 'bg-[#09090D] border-white/[0.07]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm font-bold text-white">{day}</span>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full ${
                      isPractice
                        ? 'bg-[#4C1D95]/50 text-[#C4B5FD]'
                        : 'bg-emerald-950/50 text-emerald-300'
                    }`}
                  >
                    {isPractice ? 'Training' : 'Rest Day'}
                  </span>
                </div>

                {isPractice ? (
                  <div className="space-y-2 text-[11px]">
                    <div className="p-2 rounded-lg bg-[#09090D] border border-white/10 text-[#E4E4EC]">
                      • 10m Warm-Up & Mobility
                    </div>
                    <div className="p-2 rounded-lg bg-[#09090D] border border-white/10 text-[#C4B5FD]">
                      • Core Dept Drill (
                      {Math.round((profile.weeklyHours / practiceDays.length) * 60)}m)
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#8E8EA4] leading-relaxed">
                    Protected vocal & muscular recovery day. Hydration & light stretching only.
                  </p>
                )}
              </div>

              <p className="text-[10px] text-[#6E6E85] pt-3 border-t border-white/5">
                {isPractice ? 'Active Session' : 'Recovery Protocol'}
              </p>
            </div>
          );
        })}
      </div>

      {assignments.length > 0 && (
        <div className="rounded-2xl bg-[#121218] border border-white/[0.11] p-6">
          <h3 className="text-base font-semibold text-white mb-3">Assignment Deadlines</h3>
          <div className="space-y-2">
            {assignments.map((a) => (
              <div
                key={a.id}
                className="p-3 rounded-xl bg-[#09090D] border border-white/10 flex items-center justify-between text-xs"
              >
                <span className="text-white font-medium">{a.title}</span>
                <span className="text-[#C4B5FD]">{a.deadline}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CollaborationStudioView({ user, profile, collabPosts, showToast }) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Group Dance Cover');
  const [details, setDetails] = useState('');
  const [posting, setPosting] = useState(false);

  const handleCreatePost = async (e) => {
    e.preventDefault();
    if (!user || !title.trim() || !details.trim()) return;
    setPosting(true);
    try {
      await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'collaborations'), {
        title: title.trim(),
        category,
        details: details.trim(),
        authorName: profile.displayName,
        authorHandle: profile.isMinor ? 'Protected Youth Trainee' : `@${profile.username}`,
        isMinorAuthor: Boolean(profile.isMinor),
        createdAt: Date.now(),
      });
      setTitle('');
      setDetails('');
      showToast('Collaboration project posted to studio board.');
    } catch (err) {
      showToast(err.message || 'Could not post project.', 'error');
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] uppercase tracking-[0.22em] text-[#C4B5FD]">
          Creative Ensemble & Songwriting
        </p>
        <h1 className="text-2xl font-bold text-white mt-1">Collaboration Studio</h1>
        <p className="text-xs text-[#A1A1B5] mt-1">
          Coordinate remote dance covers, songwriting hooks, and beat arrangements. Minor accounts
          never expose private contact details.
        </p>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleCreatePost}
          className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 space-y-4 h-fit"
        >
          <h2 className="text-base font-semibold text-white">Start Collaboration Project</h2>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1">
              Project Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Original Pre-Chorus Top-Line Needed"
              className="w-full rounded-xl bg-[#09090D] border border-white/15 px-3.5 py-2 text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1">
              Discipline
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-xl bg-[#09090D] border border-white/15 px-3.5 py-2 text-xs text-white"
            >
              <option>Group Dance Cover</option>
              <option>Songwriting & Top-Line</option>
              <option>Music Production & Beat Arrangement</option>
              <option>Bilingual Vocal/Rap Unit</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1">
              Creative Brief (No personal contact info)
            </label>
            <textarea
              rows={3}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Describe BPM, concept, roles needed, and target timeline..."
              className="w-full rounded-xl bg-[#09090D] border border-white/15 p-3 text-xs text-white"
            />
          </div>

          <button
            type="submit"
            disabled={posting || !title.trim() || !details.trim()}
            className="w-full py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] font-semibold text-xs hover:bg-white transition disabled:opacity-40"
          >
            {posting ? 'Publishing...' : 'Publish Project Brief'}
          </button>
        </form>

        <div className="lg:col-span-2 space-y-3">
          {collabPosts.length === 0 ? (
            <div className="rounded-2xl bg-[#121218] border border-white/[0.1] p-8 text-center">
              <p className="text-sm font-medium text-white">No active collaboration briefs yet</p>
              <p className="text-xs text-[#A1A1B5] mt-1">
                Publish the first songwriting, beat production, or group choreography project on the
                left.
              </p>
            </div>
          ) : (
            collabPosts.map((post) => (
              <div
                key={post.id}
                className="rounded-2xl bg-[#121218] border border-white/[0.11] p-5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase px-2.5 py-0.5 rounded-full bg-[#4C1D95]/45 text-[#C4B5FD]">
                    {post.category}
                  </span>
                  <span className="text-[11px] text-[#8E8EA4]">
                    {post.authorName} · {post.authorHandle}
                  </span>
                </div>
                <h3 className="text-base font-semibold text-white">{post.title}</h3>
                <p className="text-xs text-[#A1A1B5] leading-relaxed">{post.details}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function ProfileEditorView({ profile, enrollments, assignments, vaultItems, onSave }) {
  const [draftProfile, setDraftProfile] = useState({ ...profile });
  const [draftEnrollments, setDraftEnrollments] = useState({ ...enrollments });
  const [saving, setSaving] = useState(false);
  const [photoStatus, setPhotoStatus] = useState('');

  useEffect(() => {
    setDraftProfile((prev) => ({ ...profile, ...prev, avatarUrl: prev.avatarUrl ?? profile.avatarUrl }));
  }, [profile]);

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPhotoStatus('Please choose a valid image file (PNG, JPG, WebP).');
      return;
    }
    try {
      setPhotoStatus('Optimizing profile photo...');
      const compressedDataUrl = await compressImageFileToDataUrl(file, 320, 0.82);
      const updatedProfile = { ...draftProfile, avatarUrl: compressedDataUrl };
      setDraftProfile(updatedProfile);
      setSaving(true);
      await onSave(updatedProfile, draftEnrollments);
      setPhotoStatus('Profile picture updated and saved.');
    } catch (err) {
      setPhotoStatus(err?.message || 'Could not upload profile photo.');
    } finally {
      setSaving(false);
      e.target.value = '';
    }
  };

  const handleRemoveAvatar = async () => {
    const updatedProfile = { ...draftProfile, avatarUrl: '' };
    setDraftProfile(updatedProfile);
    setSaving(true);
    try {
      await onSave(updatedProfile, draftEnrollments);
      setPhotoStatus('Profile picture removed.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportJson = () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      academy: 'IDOL ACADEMY',
      profile: draftProfile,
      enrollments: draftEnrollments,
      assignmentsCount: assignments.length,
      vaultCount: vaultItems.length,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `idol-academy-backup-${draftProfile.username}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveSubmit = async () => {
    setSaving(true);
    try {
      await onSave(draftProfile, draftEnrollments);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-[#C4B5FD]">
            Account Persistence & Controls
          </p>
          <h1 className="text-2xl font-bold text-white mt-1">Trainee Profile & Settings</h1>
        </div>

        <button
          onClick={handleExportJson}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.06] border border-white/15 text-xs font-medium text-white hover:border-[#C4B5FD]/50"
        >
          <Download className="w-4 h-4 text-[#C4B5FD]" /> Export Data Backup (JSON)
        </button>
      </div>

      <div className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="relative w-20 h-20 rounded-2xl bg-[#4C1D95]/30 border border-[#C4B5FD]/40 flex items-center justify-center text-xl font-bold text-[#C4B5FD] overflow-hidden shrink-0">
            {draftProfile.avatarUrl ? (
              <img src={draftProfile.avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
            ) : (
              draftProfile.displayName.slice(0, 2).toUpperCase()
            )}
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#4C1D95]/45 border border-[#C4B5FD]/40 text-xs font-semibold text-white cursor-pointer hover:bg-[#4C1D95]/70 transition">
                <Camera className="w-3.5 h-3.5 text-[#C4B5FD]" />
                <span>{draftProfile.avatarUrl ? 'Change Profile Photo' : 'Upload Profile Photo'}</span>
                <input type="file" accept="image/*" onChange={handleAvatarChange} className="hidden" />
              </label>
              {draftProfile.avatarUrl && (
                <button
                  type="button"
                  onClick={handleRemoveAvatar}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/15 text-xs text-[#A1A1B5] hover:text-red-300 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Photo
                </button>
              )}
            </div>
            <p className="text-[11px] text-[#8E8EA4]">
              @{draftProfile.username} · {draftProfile.isMinor ? 'Youth Privacy Shield Active' : 'Private Account'}
            </p>
            {photoStatus && (
              <p className="text-[11px] text-[#C4B5FD] font-medium">{photoStatus}</p>
            )}
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1">
              Display Name
            </label>
            <input
              type="text"
              value={draftProfile.displayName}
              onChange={(e) => setDraftProfile({ ...draftProfile, displayName: e.target.value })}
              className="w-full rounded-xl bg-[#09090D] border border-white/15 px-3.5 py-2 text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1">
              Country / Region
            </label>
            <input
              type="text"
              value={draftProfile.country}
              onChange={(e) => setDraftProfile({ ...draftProfile, country: e.target.value })}
              className="w-full rounded-xl bg-[#09090D] border border-white/15 px-3.5 py-2 text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-[#A1A1B5] mb-1">
              Weekly Practice Target (Hours)
            </label>
            <input
              type="number"
              min={1}
              max={25}
              value={draftProfile.weeklyHours}
              onChange={(e) =>
                setDraftProfile({ ...draftProfile, weeklyHours: Number(e.target.value) })
              }
              className="w-full rounded-xl bg-[#09090D] border border-white/15 px-3.5 py-2 text-xs text-white"
            />
          </div>
        </div>
      </div>

      {/* Department Independent Stage & Activation Controls */}
      <div className="rounded-2xl bg-[#121218] border border-white/[0.12] p-6 space-y-4">
        <h2 className="text-base font-semibold text-white">
          Independent Department Levels & Activation
        </h2>
        <div className="space-y-3">
          {Object.values(DEPARTMENTS).map((dept) => {
            const enr = draftEnrollments[dept.key] || {
              isActive: dept.compulsory,
              stageId: 1,
              mode: 'ai_controlled',
            };
            return (
              <div
                key={dept.key}
                className="p-4 rounded-xl bg-[#09090D] border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div>
                  <span className="text-sm font-semibold text-white">{dept.title}</span>
                  <span className="ml-2 text-[10px] uppercase px-2 py-0.5 rounded bg-white/10 text-[#C4B5FD]">
                    {dept.compulsory ? 'Compulsory' : 'Optional'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {!dept.compulsory && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraftEnrollments({
                          ...draftEnrollments,
                          [dept.key]: { ...enr, isActive: !enr.isActive },
                        })
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                        enr.isActive
                          ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                          : 'bg-white/5 border-white/15 text-[#A1A1B5]'
                      }`}
                    >
                      {enr.isActive ? 'Active' : 'Inactive'}
                    </button>
                  )}

                  <select
                    value={enr.mode}
                    onChange={(e) =>
                      setDraftEnrollments({
                        ...draftEnrollments,
                        [dept.key]: { ...enr, mode: e.target.value },
                      })
                    }
                    className="rounded-lg bg-[#121218] border border-white/15 px-3 py-1.5 text-xs text-white"
                  >
                    {Object.entries(TRAINING_MODES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={enr.stageId}
                    onChange={(e) =>
                      setDraftEnrollments({
                        ...draftEnrollments,
                        [dept.key]: { ...enr, stageId: Number(e.target.value) },
                      })
                    }
                    className="rounded-lg bg-[#121218] border border-white/15 px-3 py-1.5 text-xs text-white"
                  >
                    {STAGES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex justify-end pt-3">
          <button
            onClick={handleSaveSubmit}
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#C4B5FD] text-[#09090D] font-semibold text-xs hover:bg-white transition disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Saving...
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" /> Save All Profile Settings
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
