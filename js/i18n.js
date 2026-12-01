// The page's words in Korean and English. Pick: ?lang= in the address, else the last choice, else the browser's language.
const TEXT = {
  ko: {
    title: 'DotMaker', lead: 'AI가 그린 도트풍 그림을, 한 칸에 한 색인 진짜 도트로 정리합니다',
    tidy: 'AI 도트 정리하기', tidyBg: '도트 정리 + 배경 지우기', tidyMatch: '에셋에 배경 도트 맞추기',
    demo: '예시', clear: '비우기', upload: '그림 올리기', uploadHint: '끌어다 놓거나 눌러서 고르기 · 여러 장 가능',
    dot: '도트 크기', auto: '자동', colors: '색 수', saveAt: '저장 배율', x1: '×1 (게임 엔진용)', origSize: '원본 크기',
    size: '크기', asIs: '그대로', outline: '테두리', on: '다듬기', off: '그대로',
    save: '저장', saveAll: '모두 저장', waiting: '기다리는 중', converting: '변환 중…',
    convName: n => `${n} 변환 중…`,
    meta: (w, h, step, k) => `${w}×${h} 도트 · 도트 ${step}px · ${k}색`,
    alts: '다른 크기', convFail: '변환하지 못했습니다: ',
    err_nogrid: '도트 격자를 찾지 못했습니다 · 도트 크기를 직접 넣어 보세요', err_small: '그림이 너무 작습니다',
    err_range: '도트 크기가 범위를 벗어났습니다', err_load: '그림을 읽지 못했습니다',
    saved: n => `${n}장 저장했습니다`, savedOne: n => `${n} 저장했습니다`,
    asset: '에셋', assetHint: '정리된 캐릭터 그림 하나', bgPic: '배경', bgHint: 'AI로 만든 배경 그림',
    assetBad: '정리된 도트 그림만 올릴 수 있습니다 · 먼저 위의 "도트 정리 + 배경 지우기"로 정리해 주세요',
    tooFine: '이 배경은 이 캐릭터만큼 잘게 나눌 수 없습니다 · 캐릭터를 더 크게 하거나 더 촘촘한 배경을 올려 주세요',
    charDot: '캐릭터 도트', zoom: '확대', dragHint: '캐릭터를 끌어서 옮겨 보세요',
    before: '변경 전', after: '변경 후',
    compare: '비교', grid: '격자', check: '검사', paint: '칠하기', pick: '스포이트', erase: '지우개', undo: '되돌리기',
    lvFine: '약하게', lvMid: '중간', lvStrong: '강하게',
    speck: '혼자 떨어진 점', fixSpeck: '주변 색으로', nearCol: '거의 같은 색', merge: '하나로 합치기',
    nPlaces: n => `${n}곳`, nPairs: n => `${n}쌍`,
    stageHint: '휠: 확대 · 스페이스나 오른쪽 버튼으로 끌기: 이동',
    exTitle: '이렇게 바뀝니다', faqTitle: '자주 묻는 질문',
    q1: '어떤 그림에 쓰나요?',
    a1: '챗GPT·제미나이 같은 AI가 만든 도트풍 그림에 씁니다. 확대해 보면 도트 크기가 들쭉날쭉하고 테두리가 흐린데, 이 도구는 숨어 있는 격자를 찾아서 한 칸에 한 색인 진짜 도트로 다시 만듭니다.',
    q2: '세 도구는 무엇이 다른가요?',
    a2: '첫 번째 도구는 도트만 정리하고 배경은 그대로 둡니다. 풍경이나 배경 그림에 맞습니다. 두 번째 도구는 정리한 뒤 한 가지 색으로 된 배경을 지우고 테두리를 다듬습니다. 캐릭터나 아이템에 맞습니다. 세 번째 도구는 캐릭터의 도트 크기에 맞춰 배경 그림의 도트를 다시 나눕니다.',
    q3: '올린 그림은 어떻게 되나요?',
    a3: '모든 변환은 이 브라우저 안에서 처리합니다. 그림은 어떤 서버로도 전송되지 않습니다.',
    q4: '결과가 이상하게 나오면요?',
    a4: '도트 크기에 원본 도트 한 칸의 픽셀 수를 직접 넣어 보세요. 결과 아래의 "다른 크기"를 눌러 볼 수도 있습니다. 그림을 누르면 크게 보면서 칠하기·지우개로 한 칸씩 고칠 수 있습니다.',
    q5: '저장 배율은 무엇인가요?',
    a5: '×1은 도트 한 칸을 1픽셀로 저장합니다. 게임 엔진에 넣기 좋습니다. ×2·×4는 그만큼 크게 저장하고, 원본 크기는 올린 그림과 같은 크기로 저장합니다.',
    lang: 'EN',
  },
  en: {
    title: 'DotMaker', lead: 'Turns pixel-style AI pictures into real pixel art: one colour per dot',
    tidy: 'Tidy AI pixel art', tidyBg: 'Tidy + remove background', tidyMatch: 'Match background dots to an asset',
    demo: 'Example', clear: 'Clear', upload: 'Upload pictures', uploadHint: 'Drop here or click to choose · several at once',
    dot: 'Dot size', auto: 'Auto', colors: 'Colours', saveAt: 'Save scale', x1: '×1 (for game engines)', origSize: 'Original',
    size: 'Size', asIs: 'As is', outline: 'Outline', on: 'Tidy', off: 'Keep',
    save: 'Save', saveAll: 'Save all', waiting: 'Waiting', converting: 'Converting…',
    convName: n => `Converting ${n}…`,
    meta: (w, h, step, k) => `${w}×${h} dots · dot ${step}px · ${k} colours`,
    alts: 'Other sizes', convFail: 'Could not convert: ',
    err_nogrid: 'No dot grid found · try typing a dot size', err_small: 'The picture is too small',
    err_range: 'Dot size is out of range', err_load: 'Could not read the picture',
    saved: n => `Saved ${n} pictures`, savedOne: n => `Saved ${n}`,
    asset: 'Asset', assetHint: 'One tidied character sprite', bgPic: 'Background', bgHint: 'A background made by AI',
    assetBad: 'Only tidied pixel art can go here · tidy it first with “Tidy + remove background” above',
    tooFine: 'This background cannot be split as finely as this character · make the character bigger or use a finer background',
    charDot: 'Character dot', zoom: 'Zoom', dragHint: 'Drag the character to move it',
    before: 'Before', after: 'After',
    compare: 'Compare', grid: 'Grid', check: 'Check', paint: 'Paint', pick: 'Pick', erase: 'Erase', undo: 'Undo',
    lvFine: 'Fine', lvMid: 'Medium', lvStrong: 'Bold',
    speck: 'Stray dots', fixSpeck: 'Use neighbour colour', nearCol: 'Near-identical colours', merge: 'Merge',
    nPlaces: n => `${n}`, nPairs: n => `${n} pairs`,
    stageHint: 'Wheel: zoom · Space or right-drag: pan',
    exTitle: 'What it does', faqTitle: 'FAQ',
    q1: 'What is it for?',
    a1: 'For pixel-style pictures made by AI such as ChatGPT or Gemini. Zoomed in, their dots are uneven and their edges blurry; this tool finds the hidden grid and rebuilds the picture as real pixel art, one colour per dot.',
    q2: 'How do the three tools differ?',
    a2: 'The first only tidies the dots and keeps the background: good for scenes. The second also removes a one-colour background and tidies the outline: good for characters and items. The third re-splits a background picture so its dots match a character’s dots.',
    q3: 'What happens to my pictures?',
    a3: 'Everything runs inside this browser. Your pictures are never sent to any server.',
    q4: 'What if the result looks wrong?',
    a4: 'Type the size of one original dot in pixels into Dot size, or try one of the “Other sizes” under the result. Click a picture to see it large and fix single dots with Paint and Erase.',
    q5: 'What is the save scale?',
    a5: '×1 saves one pixel per dot, best for game engines. ×2 and ×4 save it larger, and Original saves it at the uploaded picture’s size.',
    lang: '한국어',
  },
};

const KEY = 'dotmaker-lang';
const asked = new URLSearchParams(location.search).get('lang');
let kept = null;
try { kept = localStorage.getItem(KEY); } catch {}
export let lang = TEXT[asked] ? asked : TEXT[kept] ? kept
  : /^ko\b/i.test((navigator.languages && navigator.languages[0]) || navigator.language || '') ? 'ko' : 'en';

export function L(key, ...args) {
  const v = TEXT[lang][key] ?? TEXT.ko[key] ?? key;
  return typeof v === 'function' ? v(...args) : v;
}

const listeners = [];
export const onLang = fn => listeners.push(fn);

export function applyLang() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach(el => (el.textContent = L(el.dataset.i18n)));
  document.querySelectorAll('[data-i18n-ph]').forEach(el => (el.placeholder = L(el.dataset.i18nPh)));
  listeners.forEach(fn => fn());
}

export function toggleLang() {
  lang = lang === 'ko' ? 'en' : 'ko';
  try { localStorage.setItem(KEY, lang); } catch {}
  applyLang();
}
