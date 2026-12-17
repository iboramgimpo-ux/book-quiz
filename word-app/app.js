(async function () {
  "use strict";

  const GAP_AFTER_WORD_MS = 3000;   // 단어 읽고 나서 쉬는 시간
  const GAP_AFTER_DEF_MS  = 1200;   // 영영풀이 끝나고 다음 단어로 넘어가기 전 쉬는 시간
  const GAP_BEFORE_MOTION_MS = 800; // 단어 읽고 나서 그림이 움직이기 시작하기까지
  const GAP_AFTER_MOTION_MS  = 1000; // 그림 움직임이 끝나고 영영풀이를 읽기까지

  const listView   = document.getElementById('list-view');
  const playerView = document.getElementById('player-view');
  const gridContainer = document.getElementById('grid-container');
  const wordCountEl = document.getElementById('word-count');
  const alphaStrip = document.getElementById('alpha-strip');
  const searchInput = document.getElementById('search-input');

  const cardImage = document.getElementById('card-image');
  const progressLabel = document.getElementById('progress-label');
  const statusPill = document.getElementById('status-pill');
  const backBtn = document.getElementById('back-btn');
  const autoBtn = document.getElementById('auto-btn');
  const prevBtn = document.getElementById('prev-btn');
  const nextBtn = document.getElementById('next-btn');
  const cardStage = document.getElementById('card-stage');
  const cardFrame = document.getElementById('card-frame');
  const hsLayer = document.getElementById('hs-layer');
  const popup = document.getElementById('popup');
  const rotateHint = document.getElementById('rotate-hint');

  const audioW = document.getElementById('audio-w');
  const audioD = document.getElementById('audio-d');
  const audioR = document.getElementById('audio-r');
  const audioS = document.getElementById('audio-s');
  const motionVideo = document.getElementById('motion-video');
  const pulse = document.getElementById('pulse');
  const welcomeLine = document.getElementById('welcome-line');

  // ---------- 미리보기 모드 (관리자 화면에서 ?preview=1 로 열 때) ----------
  // 관리자가 학생 화면을 그냥 보기 위한 모드입니다.
  //   · Firebase(학습 기록·진도·퀴즈 결과)에 아무것도 쓰지 않습니다 (읽기만 함)
  //   · 이 기기의 localStorage 도 건드리지 않고 메모리에만 둡니다 (관리자 폰에 기록이 남지 않게)
  const PREVIEW = (() => { try { return new URLSearchParams(location.search).get('preview') === '1'; } catch (e) { return false; } })();
  // ---------- 공용 계정(김포센터) 모드 ----------
  // 센터에서 여러 사람이 함께 쓰는 계정입니다. 기록을 남기지 않고(서버·이 기기 모두) 항상 하루 30단어로 시작합니다.
  //   · 켜져 있는 동안 화면은 그대로 동작합니다 (1/30 → 30/30, 퀴즈, 받아쓰기 모두)
  //   · 새로고침하거나 다른 태블릿에서 열면 언제나 깨끗한 상태로 시작합니다
  //   · 판별: 학생 ID가 st_1791092556057_uc882 이거나, 학생 이름이 '김포센터'
  const SHARED_ID = 'st_1791092556057_uc882';
  const SHARED_NAME = '김포센터';
  const SHARED_GOAL = 30;
  let SHARED = false;          // 학생 문서를 읽은 뒤 이름으로도 판별하므로 바뀔 수 있습니다
  // 기록을 기기에 남기지 않는 모드 (미리보기 · 공용 계정)
  const memOnly = () => PREVIEW || SHARED;
  const memStore = {};
  function storeGet(k) {
    if (memOnly()) return Object.prototype.hasOwnProperty.call(memStore, k) ? memStore[k] : null;
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }
  function storeSet(k, v) {
    if (memOnly()) { memStore[k] = v; return; }
    try { localStorage.setItem(k, v); } catch (e) {}
  }

  // ---------- 학생 식별 (관리자 페이지에서 만들어준 링크의 ?student= 값) ----------
  // 링크에 학생 값이 없거나, 등록되지 않은 값이면 단어장 대신 안내 화면만 보여줍니다.
  // 학생 식별: 링크의 ?student=... 가 기본. 홈 화면 앱으로 열었는데 주소에 학생 정보가 없으면 마지막으로 접속한 학생으로 복원
  const studentId = (() => {
    let id = new URLSearchParams(location.search).get('student') || null;
    if (PREVIEW) return id;          // 미리보기: 주소에 있는 학생만 쓰고, 기억해 두지 않습니다
    if (id === SHARED_ID) SHARED = true;      // 공용 계정: 기기에 아무것도 남기지 않습니다
    try {
      if (!id && window.matchMedia && matchMedia('(display-mode: standalone)').matches) id = storeGet('dk_last_student') || null;
      if (id === SHARED_ID) SHARED = true;
      // 마지막 학생 기억은 학생 확인(이름까지) 뒤에 남깁니다 — 공용 계정이면 남기지 않음
    } catch (e) {}
    return id;
  })();
  // 공용 계정은 기존 진행 기록을 읽지 않고(=깨끗하게 시작) 항상 목표 30단어로 시작합니다.
  function freshProg() { return { cycle: 1, maxIdx: -1, reachedEnd: false }; }

  function showGate(title, msg) {
    listView.classList.add('hidden');
    playerView.classList.add('hidden');
    const g = document.createElement('div');
    g.style.cssText = 'min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:Jua,sans-serif;';
    g.innerHTML = '<div style="font-size:48px;margin-bottom:12px">🔒</div>'
      + '<h2 style="margin:0 0 8px;font-size:22px"></h2>'
      + '<p style="margin:0;color:#666;line-height:1.5"></p>';
    g.querySelector('h2').textContent = title;
    g.querySelector('p').textContent = msg;
    document.body.appendChild(g);
  }

  // ---------- 학습 기록 저장 위치: kv 컬렉션의 "dkprog_학생ID" 문서 ----------
  let studentName = '학생';
  let prog = null;           // 서버에 저장된 학습 기록 (없으면 null)
  let progReadOk = false;    // 기록을 정상적으로 읽었는지 (읽기 실패 시 덮어쓰기 방지)
  const progDocId = studentId ? 'dkprog_' + studentId : null;

  // 'ok' | 'invalid' | 'error'
  async function verifyStudent() {
    if (PREVIEW) {
      // 미리보기는 기록을 읽기만 합니다 (공용 계정 이름 판별에도 씁니다).
      // 미리보기: 학생이 지정되어 있으면 이름만 읽어 오고, 못 읽어도 그냥 '학생'으로 엽니다.
      if (studentId && typeof db !== 'undefined') {
        try {
          const [doc, pd] = await Promise.all([
            db.collection('students').doc(studentId).get(),
            db.collection('kv').doc(progDocId).get().catch(() => null),
          ]);
          if (doc.exists) studentName = doc.data().name || '학생';
          if (pd && pd.exists) prog = pd.data();
        } catch (e) { /* 읽기 실패해도 미리보기는 계속 */ }
      }
      if (SHARED_ID === studentId) SHARED = true;
      if (String(studentName || '').replace(/\s+/g, '') === SHARED_NAME) SHARED = true;
      if (SHARED) prog = freshProg();      // 공용 계정: 기존 기록을 쓰지 않습니다
      else if (!prog || typeof prog.cycle !== 'number') prog = freshProg();  // 미리보기용(메모리에만)
      progReadOk = true;
      welcomeLine.textContent = (studentName && studentName !== '학생')
        ? `${studentName} 학생, 안녕하세요! 단어를 터치하면 읽어줘요`
        : '단어를 터치하면 읽어줘요';
      return 'ok';
    }
    if (!studentId || typeof db === 'undefined') return 'invalid';
    try {
      const [doc, pd] = await Promise.all([
        db.collection('students').doc(studentId).get(),
        // 공용 계정(ID로 이미 판별된 경우)은 진행 기록을 읽지 않습니다
        SHARED ? null : db.collection('kv').doc(progDocId).get().catch(() => null),
      ]);
      if (!doc.exists) return 'invalid';
      studentName = doc.data().name || '학생';
      welcomeLine.textContent = `${studentName} 학생, 안녕하세요! 단어를 터치하면 읽어줘요`;
      if (String(studentName || '').replace(/\s+/g, '') === SHARED_NAME) SHARED = true;
      if (SHARED) { prog = freshProg(); progReadOk = true; return 'ok'; }
      if (pd) { progReadOk = true; prog = pd.exists ? pd.data() : null; }
      return 'ok';
    } catch (e) {
      return 'error';
    }
  }

  listView.classList.add('hidden');            // 확인이 끝나기 전에는 목록을 가려둡니다
  const studentCheck = verifyStudent();        // 데이터 파일 로딩과 동시에 진행

  // ---------- 데이터 로드 (파일들을 동시에 요청 — 순서대로 기다리지 않음) ----------
  // 코드 → 실제 영어 단어 (검색·진도 기록·정렬용). 파일 이름은 words.json의 코드 그대로 사용합니다.
  const wordNames = {"ABOV":"above","ACCI":"accident","ACRO":"acrobat","ACT0":"act","ADD0":"add","ADDR":"address","ADUL":"adult","AIRP":"aeroplane","AIRT":"airport","ALLI":"alligator","ALPH":"alphabet","AMBU":"ambulance","ANCH":"anchor","ANGR":"angry","ANIM":"animal","ANKL":"ankle","ANT0":"ant","APE0":"ape","APPL":"apple","AQUA":"aquarium","ARM0":"arm","ARMA":"armadillo","ARRO":"arrow","ARTI":"artist","ASTR":"astronaut","ATHL":"athlete","AUDI":"audience","AUTH":"author","AVAL":"avalanche","BABY":"baby","BAC1":"back","BAC2":"back","BAKE":"bake","BALA":"balance","BALL":"ball","BALN":"balloon","BANA":"banana","BAND":"band","BANG":"bandage","BANK":"bank","BANP":"bank","BARB":"barbecue","BARN":"barn","BASE":"baseball","BASK":"basket","BAT1":"bat","BAT2":"bat","BATH":"bath","BATT":"battery","BEAC":"beach","BEAD":"beard","BEAK":"beak","BEAR":"bear","BEAV":"beaver","BED0":"bed","BEE0":"bee","BEET":"beetle","BEHI":"behind","BELL":"bell","BELO":"below","BELT":"belt","BERR":"berry","BETW":"between","BICY":"bicycle","BIG0":"big","BINO":"binoculars","BIRD":"bird","BIRT":"birthday","BITE":"bite","BLAC":"black","BLAN":"blanket","BLIN":"blind","BLOO":"blood","BLOS":"blossom","BLOU":"blouse","BLOW":"blow","BLUE":"blue","BOAT":"boat","BODY":"body","BONE":"bone","BOOK":"book","BOOM":"boomerang","BOTL":"bottle","BOTM":"bottom","BOWL":"bowl","BOX0":"box","BOY0":"boy","BRAI":"brain","BRAN":"branch","BREA":"bread","BREK":"break","BRFS":"breakfast","BRID":"bride","BRIG":"bridge","BROW":"brown","BRUS":"brush","BUCK":"bucket","BUD0":"bud","BUIL":"building","BUL1":"bulb","BUL2":"bulb","BULL":"bulldozer","BURG":"burglar","BURN":"burn","BUS0":"bus","BUTE":"butter","BUTF":"butterfly","BUTN":"button","BUTT":"button","BUY0":"buy","CABB":"cabbage","CABI":"cabin","CACT":"cactus","CALC":"calculator","CALE":"calendar","CAML":"camel","CAMM":"camera","CAMP":"camp","CAN0":"can","CAND":"candle","CANO":"canoe","CAP0":"cap","CAR0":"car","CARN":"carnation","CARP":"carpenter","CARR":"carrot","CARY":"carry","CASS":"cassette","CAST":"castle","CAT0":"cat","CATC":"catch","CATE":"caterpillar","CAUL":"cauliflower","CAVE":"cave","CENT":"centipede","CERE":"cereal","CHAI":"chair","CHAM":"chameleon","CHAP":"champion","CHAR":"chart","CHAS":"chase","CHEA":"cheap","CHEC":"check out","CHEE":"cheer","CHES":"cheese","CHET":"cheetah","CHEX":"chess","CHEZ":"chest","CHIC":"chicken","CHLD":"child","CHMN":"chimney","CHMP":"chimpanzee","CHN0":"chin","CHOC":"chocolate","CHOI":"choir","CHOO":"choose","CHOP":"chopsticks","CHUR":"church","CIRC":"circle","CITY":"city","CLAP":"clap","CLAW":"claw","CLEA":"clean","CLIF":"cliff","CLIM":"climb","CLOC":"clock","CLOT":"clothes","CLOU":"cloud","CLOW":"clown","COAT":"coat","COBW":"cobweb","COCK":"cockpit","COCO":"coconut","COCU":"cocoon","COFF":"coffee","COLD":"cold","COLO":"colour","COMP":"compact disc","COMT":"computer","COND":"conductor","CONE":"cone","CONT":"continent","COOK":"cook","CORN":"corner","COTN":"cotton","COTU":"count","COU1":"country","COU2":"countryside","COUS":"cousin","COW0":"cow","CRAB":"crab","CRAN":"crane","CRAW":"crawl","CRAY":"crayon","CRIC":"cricket","CROC":"crocodile","CROW":"crow","CROX":"crowd","CROY":"crown","CRUT":"crutch","CRY0":"cry","CUB0":"cub","CUBE":"cube","CUCU":"cucumber","CUP0":"cup","CUPB":"cupboard","CURT":"curtain","CURV":"curve","CUSH":"cushion","CUT0":"cut","DAFF":"daffodil","DAIS":"daisy","DAM0":"dam","DANC":"dance","DAND":"dandelion","DAY0":"day","DEAF":"deaf","DEER":"deer","DENT":"dentist","DESE":"desert","DESK":"desk","DESS":"dessert","DETE":"detective","DGRM":"diagram","DIA1":"diamond","DIA2":"diamond","DIAR":"diary","DICT":"dictionary","DIFF":"different","DINN":"dinner","DINO":"dinosaur","DIRT":"dirty","DISG":"disguise","DIVE":"dive","DOCT":"doctor","DOG0":"dog","DOLL":"doll","DOLP":"dolphin","DONK":"donkey","DOOR":"door","DOUB":"double","DOWN":"down","DRAG":"dragon","DRAN":"dragonfly","DRAW":"draw","DRAX":"drawer","DRE1":"dress","DRE2":"dress","DRIL":"drill","DRIN":"drink","DRIV":"drive","DRO1":"drop","DRO2":"drop","DRUM":"drum","DRY0":"dry","DUCK":"duck","DUMP":"dump truck","EAGL":"eagle","EAR0":"ear","EARH":"earth","EARQ":"earthquake","EASE":"easel","EAT0":"eat","EGG0":"egg","EIGH":"eight","ELBO":"elbow","ELEC":"electricity","ELEP":"elephant","EMPT":"empty","EMU0":"emu","ENGI":"engine","ENGR":"engineer","ENTR":"enter","ENVE":"envelope","ENVI":"environment","EQUA":"equal","EQUT":"equator","ESCA":"escalator","EXER":"exercise","EXIT":"exit","EXPE":"expensive","EXPL":"explode","EYE0":"eye","FABL":"fable","FACE":"face","FACT":"fact","FACY":"factory","FAIR":"fair","FALL":"fall","FAMI":"family","FAN0":"fan","FARM":"farm","FAST":"fast","FAT0":"fat","FEAT":"feather","FIGH":"fight","FILM":"film","FING":"finger","FINP":"fingerprint","FINS":"finish","FIRE":"fire","FIRN":"fire engine","FIRS":"first","FIRT":"first aid","FIS1":"fish","FIS2":"fish","FIVE":"five","FLAG":"flag","FLIP":"flipper","FLOA":"float","FLOO":"flood","FLOU":"flour","FLOW":"flower","FLUT":"flute","FLY1":"fly","FLY2":"fly","FOG0":"fog","FOLD":"fold","FOOD":"food","FOOT":"foot","FOP1":"football","FOP2":"american football","FORE":"forest","FORK":"fork","FOSS":"fossil","FOUN":"fountain","FOUR":"four","FOX0":"fox","FRIE":"friend","FROG":"frog","FRON":"front","FRUI":"fruit","FRYP":"frying pan","FULL":"full","FUR0":"fur","FURN":"furniture","GAME":"game","GARA":"garage","GARB":"rubbish","GARD":"garden","GATE":"gate","GEOG":"geography","GIAN":"giant","GIRA":"giraffe","GIRL":"girl","GIVE":"give","GLAS":"glass","GLES":"glasses","GLOB":"globe","GLOV":"glove","GLUE":"glue","GOAL":"goal","GOAT":"goat","GOGG":"goggles","GOLD":"gold","GOLE":"goldfish","GOLF":"golf","GOOS":"goose","GORI":"gorilla","GRAA":"grandparent","GRAE":"grape","GRAF":"grapefruit","GRAS":"grass","GRAZ":"grasshopper","GREE":"green","GROW":"grow","GUIT":"guitar","GYMN":"gymnast","HABI":"habitat","HAIR":"hair","HALF":"half","HAMM":"hammer","HAND":"hand","HANE":"handle","HANG":"hang","HANR":"hangar","HAPP":"happy","HARB":"harbour","HAT0":"hat","HAWK":"hawk","HEAD":"head","HEAL":"headlight","HEAR":"hearing aid","HEE1":"heart","HEE2":"heart","HEEA":"heavy","HEEL":"heel","HELI":"helicopter","HELM":"helmet","HELP":"help","HIBE":"hibernate","HIDE":"hide","HIGH":"high","HILL":"hill","HIP0":"hip","HIPP":"hippopotamus","HOLD":"hold","HOLE":"hole","HONE":"honey","HOOF":"hoof","HOP0":"hop","HOR1":"horn","HOR2":"horn","HORS":"horse","HOSP":"hospital","HOT0":"hot","HOTE":"hotel","HOUS":"house","HUG0":"hug","HUGE":"huge","HUND":"hundred","HURR":"hurricane","HYEN":"hyena","ICE0":"ice","ICEC":"ice cream","ICEG":"iceberg","ICIC":"icicle","IGLO":"igloo","IGUA":"iguana","IMAG":"imaginary","INJE":"injection","INJU":"injure","INSE":"insect","INSI":"inside","INST":"instrument","INVE":"invent","INVI":"invite","IRON":"iron","ISLA":"island","IVY0":"ivy","JACK":"jacket","JAGU":"jaguar","JAM0":"jam","JAR0":"jar","JAW0":"jaw","JEAN":"jeans","JELL":"jellyfish","JEWE":"jewel","JIGS":"jigsaw puzzle","JUDO":"judo","JUG0":"jug","JUGG":"juggle","JUIC":"juice","JUMP":"jump","KANG":"kangaroo","KARA":"karate","KEY0":"key","KICK":"kick","KING":"king","KISS":"kiss","KITC":"kitchen","KITE":"kite","KITT":"kitten","KNEE":"knee","KNEL":"kneel","KNIF":"knife","KNIG":"knight","KNIT":"knit","KNOC":"knock","KNOT":"knot","KOAL":"koala","LABO":"laboratory","LADD":"ladder","LADY":"ladybird","LAKE":"lake","LAMB":"lamb","LAMP":"lamp","LAND":"land","LARG":"large","LAUG":"laugh","LAWN":"lawn","LEAF":"leaf","LEFT":"left","LEG0":"leg","LEMO":"lemon","LEOP":"leopard","LETR":"letter","LETT":"lettuce","LIBR":"library","LICK":"lick","LIFE":"lifeboat","LIFT":"lift","LIH1":"light","LIH2":"light","LIHS":"lighthouse","LING":"lightning","LION":"lion","LIP0":"lip","LIQU":"liquid","LITR":"litter","LITT":"little","LIZA":"lizard","LOBS":"lobster","LOCK":"lock","LOG0":"log","LONG":"long","LOOK":"look","LOSE":"lose","LOVE":"love","LOW0":"low","LUGG":"luggage","LUNC":"lunch","LUNG":"lung","MACH":"machine","MAGA":"magazine","MAGI":"magic","MAGN":"magnet","MAGS":"magnifying glass","MAMM":"mammal","MAN0":"man","MAP0":"map","MARK":"market","MASK":"mask","MATC":"match","MATH":"mathematics","MEAL":"meal","MEAS":"measure","MEAT":"meat","MECH":"mechanic","MEDA":"medal","MEDI":"medicine","MEET":"meet","MELT":"melt","META":"metal","MICR":"microphone","MICS":"microscope","MICW":"microwave oven","MIDN":"midnight","MILK":"milk","MINE":"mine","MINR":"mineral","MIRR":"mirror","MIX0":"mix","MONE":"money","MONK":"monkey","MONS":"monster","MONT":"month","MOON":"moon","MOSQ":"mosque","MOST":"mosquito","MOTH":"moth","MOTO":"motorcycle","MOUN":"mountain","MOUS":"mouse","MOUT":"mouth","MOUZ":"moustache","MOVE":"move","MUD0":"mud","MUSC":"muscle","MUSE":"museum","MUSH":"mushroom","MUSI":"music","MUSN":"musician","NAIL":"nail","NARR":"narrow","NATR":"nature","NECK":"neck","NEED":"needle","NEST":"nest","NET0":"net","NEW0":"new","NEWS":"newspaper","NEWT":"newt","NIGH":"night","NINE":"nine","NOIS":"noise","NOON":"midday","NOSE":"nose","NUMB":"number","NURS":"nurse","NUT1":"nut","NUT2":"nut","OAR0":"oar","OCEA":"ocean","OCTO":"octopus","OFFI":"office","OIL0":"oil","OLD0":"old","ONE0":"one","ONIO":"onion","OPEN":"open","OPER":"opera","OPPO":"opposite","OPTO":"optician","ORA1":"orange","ORA2":"orange","ORAN":"orang-utan","ORCH":"orchard","ORCS":"orchestra","ORGA":"organ","OSTR":"ostrich","OTTE":"otter","OUTS":"outside","OVAL":"oval","OVEN":"oven","OVER":"over","OWL0":"owl","OYST":"oyster","PACK":"package","PAGE":"page","PAI1":"paint","PAI2":"paint","PAIR":"pair","PALA":"palace","PALM":"palm","PALT":"palm tree","PAND":"panda","PANT":"panther","PANZ":"trousers","PAPE":"paper","PARA":"parachute","PARE":"parent","PARK":"park","PARQ":"park","PARR":"parrot","PART":"party","PASS":"passenger","PATH":"path","PATI":"patient","PAW0":"paw","PAY0":"pay","PEA0":"pea","PEAC":"peach","PEAK":"peacock","PEAN":"peanut","PEAR":"pear","PEAV":"pearl","PEBB":"pebble","PEE1":"peel","PEE2":"peel","PELI":"pelican","PEN0":"pen","PENC":"pencil","PENG":"penguin","PEOP":"people","PEPP":"pepper","PET0":"pet","PETA":"petal","PHOG":"photograph","PHOT":"photographer","PIAN":"piano","PICN":"picnic","PICT":"picture","PIE0":"pie","PIG0":"pig","PIGE":"pigeon","PILE":"pile","PILL":"pillow","PILO":"pilot","PIN0":"pin","PINE":"pineapple","PINK":"pink","PIPE":"pipe","PIRA":"pirate","PLAE":"planet","PLAN":"plant","PLAS":"plastic","PLAT":"plate","PLH1":"play","PLH2":"play","PLUM":"plum","PLUR":"plumber","POCK":"pocket","POEM":"poem","POIN":"point","POLA":"polar bear","POLC":"police officer","POLI":"polish","POLL":"pollution","POND":"pond","PONY":"pony","POPP":"poppy","PORC":"porcupine","POST":"post office","POTA":"potato","POUR":"pour","PRES":"present","PRIC":"price","PRIN":"prince","PRIZ":"prize","PROB":"problem","PROP":"propeller","PUDD":"puddle","PULL":"pull","PUMP":"pump","PUNC":"puncture","PUPA":"pupa","PUPP":"puppet","PUPY":"puppy","PURP":"purple","PUSH":"push","PUZZ":"puzzle","PYRA":"pyramid","PYTH":"python","QUAT":"quarter","QUEE":"queen","QUES":"question","QUIC":"quick","QUIE":"quiet","QUIL":"quilt","QUIZ":"quiz","RABB":"rabbit","RACC":"raccoon","RACE":"race","RACR":"racing car","RADA":"radar","RADI":"radio","RAFT":"raft","RAIL":"railway","RAIN":"rain","RANF":"rainforest","RANW":"rainbow","RAT0":"rat","REAC":"reach","READ":"read","RECR":"recorder","RECT":"rectangle","RECY":"recycle","RED0":"red","REFR":"refrigerator","REPA":"repair","REPT":"reptile","RESC":"rescue","REST":"restaurant","RHIN":"rhinoceros","RHYM":"rhyme","RIBB":"ribbon","RICE":"rice","RIDD":"riddle","RIDE":"ride","RIGH":"right","RIN1":"ring","RIN2":"ring","RIVE":"river","ROAD":"road","ROBO":"robot","ROC1":"rock","ROC2":"rock","ROCT":"rocket","ROLL":"roll","ROOF":"roof","ROOM":"room","ROOT":"root","ROPE":"rope","ROSE":"rose","ROUN":"round","ROW1":"row","ROW2":"row","RUG0":"rug","RULE":"ruler","RUN0":"run","RUNW":"runway","SAD0":"sad","SADD":"saddle","SAI1":"sail","SAI2":"sail","SALA":"salad","SALT":"salt","SAME":"same","SAND":"sand","SANW":"sandwich","SATE":"satellite","SAUC":"saucepan","SAW0":"saw","SCA1":"scale","SCA2":"scale","SCAR":"scarf","SCHO":"school","SCIE":"scientist","SCIS":"scissors","SCOR":"scorpion","SCRA":"scratch","SCRE":"screw","SCRU":"scrub","SEA0":"sea","SEAG":"seagull","SEAH":"sea horse","SEAL":"seal","SEAS":"season","SEAT":"seat belt","SEAW":"seaweed","SEE0":"see","SEED":"seed","SEES":"seesaw","SELL":"sell","SENT":"sentence","SEVE":"seven","SEW0":"sew","SHAD":"shadow","SHAK":"shake","SHAP":"shape","SHAR":"share","SHAX":"shark","SHAZ":"sharp","SHEE":"sheep","SHEF":"shelf","SHEL":"shell","SHIP":"ship","SHIR":"shirt","SHOE":"shoe","SHOO":"short","SHOR":"shoulder","SHOU":"shout","SHOV":"shovel","SHOW":"shower","SHRI":"shrimp","SHUT":"shut","SIDE":"side","SING":"sing","SINK":"sink","SIT0":"sit","SIX0":"six","SKAT":"skate","SKBD":"skateboard","SKEL":"skeleton","SKI0":"ski","SKIN":"skin","SKIP":"skip","SKIR":"skirt","SKY0":"sky","SKYS":"skyscraper","SLED":"sledge","SLEE":"sleep","SLIC":"slice","SLID":"slide","SLOW":"slow","SMAL":"small","SMIL":"smile","SNAI":"snail","SNAK":"snake","SNOO":"snow","SNOW":"snowman","SOAP":"soap","SOCC":"soccer","SOCK":"sock","SOLI":"solid","SPAC":"space","SPAF":"spacecraft","SPAR":"sparrow","SPEL":"spell","SPID":"spider","SPIL":"spill","SPOO":"spoon","SPOR":"sport","SQAR":"square","SQAS":"squash","SQEZ":"squeeze","SQRL":"squirrel","STAB":"stable","STAM":"stamp","STAN":"stand","STAR":"star","STAS":"starfish","STAT":"start","STAX":"state","STEE":"steering wheel","STEM":"stem","STON":"stone","STOP":"stopwatch","STOR":"shop","STOY":"story","STRA":"strawberry","STRE":"stream","STRF":"street","STRI":"string","STRP":"stripe","SUBM":"submarine","SUBT":"subtract","SUGA":"sugar","SUM0":"sum","SUN0":"sun","SUNG":"sunglasses","SUPE":"supermarket","SWAN":"swan","SWIM":"swim","SWMM":"swimming pool","SWNG":"swing","SYNA":"synagogue","TABL":"table","TADP":"tadpole","TAIL":"tail","TALL":"tall","TAMB":"tambourine","TAXI":"taxi","TEA0":"tea","TEAC":"teacher","TEAM":"team","TEAS":"tear","TEAT":"tear","TELE":"telephone","TELS":"telescope","TELV":"television","TEMP":"temple","TEN0":"ten","TENN":"tennis","TENT":"tent","THEA":"theatre","THER":"thermometer","THIG":"thigh","THIN":"thin","THOR":"thorn","THRA":"thread","THRE":"three","THRO":"throat","THUM":"thumb","TICK":"ticket","TIE1":"tie","TIE2":"tie","TIGE":"tiger","TILE":"tile","TIME":"time","TIPT":"tiptoe","TIRE":"tired","TOAD":"toad","TOBO":"toboggan","TOE0":"toe","TOIL":"toilet","TOMA":"tomato","TONG":"tongue","TOOL":"tool","TOOT":"tooth","TOOX":"toothbrush","TOP0":"top","TORN":"tornado","TOUC":"toucan","TOWE":"towel","TOWN":"town","TOY0":"toy","TRAC":"tractor","TRAF":"traffic","TRAI":"train","TRAN":"transparent","TRAY":"tray","TREA":"treasure","TREE":"tree","TRIA":"triangle","TRIC":"trick","TRIL":"tricycle","TROP":"trophy","TRUC":"truck","TRUM":"trumpet","TRUN":"trunk","TSHI":"t-shirt","TUGB":"tugboat","TULI":"tulip","TUNN":"tunnel","TURK":"turkey","TURT":"turtle","TUSK":"tusk","TWIG":"twig","TWIN":"twin","TWO0":"two","UMBR":"umbrella","UNDE":"under","UNDR":"underwear","UNDS":"undress","UNIC":"unicorn","UNIV":"university","UP00":"up","VACU":"vacuum cleaner","VALL":"valley","VEGE":"vegetable","VEHI":"vehicle","VET0":"vet","VIDE":"video tape","VILL":"village","VINE":"vine","VIOL":"violin","VOLC":"volcano","VULT":"vulture","WAGO":"wagon","WAIT":"waiter","WALK":"walk","WALL":"wallaby","WALT":"wallet","WALU":"walrus","WASH":"wash","WAT1":"watch","WAT2":"watch","WATE":"water","WATF":"waterfall","WATL":"water lily","WATM":"watermelon","WAV1":"wave","WAV2":"wave","WEAR":"wear","WEAT":"weather","WEDD":"wedding","WEEK":"week","WEIG":"weigh","WET0":"wet","WHAL":"whale","WHEA":"wheat","WHEE":"wheel","WHLB":"wheelbarrow","WHLC":"wheelchair","WHSK":"whiskers","WHSP":"whisper","WHST":"whistle","WHTE":"white","WIDE":"wide","WIND":"wind","WINE":"windmill","WINF":"window","WING":"wing","WIRE":"wire","WITC":"witch","WIZA":"wizard","WOLF":"wolf","WOMA":"woman","WOOD":"wood","WOOL":"wool","WORL":"world","WORM":"worm","WRIN":"wrinkle","WRIS":"wrist","WRIT":"write","XRAY":"x-ray","XYLO":"xylophone","YACH":"yacht","YAWN":"yawn","YEAR":"year","YELL":"yellow","YOGU":"yoghurt","YOLK":"yolk","YOUN":"young","ZEBR":"zebra","ZERO":"zero","ZIPP":"zipper","ZOO0":"zoo"};
  const [words, hotspots, motion, redAudioList] = await Promise.all([
    fetch('words.json').then(r => r.json()),
    // 터치 영역 좌표 (파란 단어 / 영영풀이 첫 줄 / 빨간 단어 / 그림). 없어도 앱은 동작합니다.
    fetch('hotspots.json').then(r => r.json()).catch(() => ({})),
    // 단어별 움직임 정보: { t:'v' 원본 애니메이션 영상 | t:'s' 효과음만, d:길이(초) }. 없으면 예전처럼 단어→영영풀이만.
    fetch('motion.json').then(r => r.json()).catch(() => ({})),
    // 빨간 단어 중 카드 단어와 모양이 다른 것(복수형·-ing·비교급 등)의 녹음 파일 목록. 없으면 TTS로 읽어줍니다.
    fetch('red_audio.json').then(r => r.json()).catch(() => []),
  ]);
  const checkResult = await studentCheck;
  if (checkResult === 'invalid') {
    showGate('선생님이 보내준 내 링크로 들어와 주세요', '주소가 잘못되었거나 일부가 지워졌어요. 받은 링크를 다시 눌러 주세요.');
    return;
  }
  if (checkResult === 'error') {
    showGate('연결을 확인해 주세요', '인터넷 연결이 불안정해요. 연결을 확인하고 링크를 다시 열어 주세요.');
    return;
  }
  // 이 기기에서 마지막으로 연 학생을 기억 (공용 계정은 기기에 남기지 않음)
  if (!PREVIEW && !SHARED && studentId) { try { storeSet('dk_last_student', studentId); } catch (e) {} }
  listView.classList.remove('hidden');

  const redAudio = new Set(redAudioList);
  // 카드 순서를 코드순이 아니라 실제 단어의 알파벳순으로 정렬 (같은 단어는 words.json 순서 유지)
  const sortKey = (c) => String(wordNames[c] || c).toLowerCase().replace(/-/g, '');
  words.sort((a, b) => { const x = sortKey(a), y = sortKey(b); return x < y ? -1 : x > y ? 1 : 0; });
  const indexOfCode = new Map(words.map((c, i) => [c, i]));
  const nameOf = (code) => wordNames[code] || code;               // 실제 단어 (없으면 코드)
  const norm = (t) => String(t).toLowerCase().replace(/[\s\-]+/g, '');   // 소문자 + 공백/하이픈 무시

  // ---------- 학습 기록 (몇 바퀴 / 어디까지) ----------
  const FV = firebase.firestore.FieldValue;
  const LAST_IDX = words.length - 1;
  let saveTimer = null;
  let dirty = null;          // 아직 서버에 못 보낸 변경 내용

  function queueSave(fields) {
    if (memOnly()) return;                         // 미리보기·공용 계정: 서버에 저장하지 않음
    dirty = Object.assign(dirty || {}, fields);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 2000);
  }
  function flushSave() {
    clearTimeout(saveTimer); saveTimer = null;
    if (memOnly()) { dirty = null; return; }    // 미리보기·공용 계정: 서버에 저장하지 않음
    if (!dirty || !progDocId) return;
    const data = dirty; dirty = null;
    db.collection('kv').doc(progDocId)
      .set(Object.assign({ name: studentName, total: words.length, updatedAt: FV.serverTimestamp() }, data), { merge: true })
      .catch(() => { dirty = Object.assign(data, dirty || {}); });   // 실패하면 다음 기회에 다시 보냄
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
  window.addEventListener('pagehide', flushSave);

  // 단어 카드를 열 때 호출 (목록에서 터치 / 다음 버튼)
  function trackProgress(idx) {
    if (!prog || typeof prog.cycle !== 'number') return;      // 바퀴 수 입력 전에는 기록하지 않음
    // 마지막 단어까지 갔다가 첫 단어로 돌아오면 한 바퀴 완료 (서버 값을 +1 하므로 관리자가 고친 값도 유지됨)
    if (prog.reachedEnd && idx === 0) {
      prog.cycle += 1; prog.maxIdx = 0; prog.reachedEnd = false;
      queueSave({ cycle: FV.increment(1), maxIdx: 0, lastWord: nameOf(words[0]), reachedEnd: false });
      return;
    }
    const cur = typeof prog.maxIdx === 'number' ? prog.maxIdx : -1;
    if (idx > cur) {
      prog.maxIdx = idx;
      if (idx === LAST_IDX) prog.reachedEnd = true;
      queueSave({ maxIdx: idx, lastWord: nameOf(words[idx]), reachedEnd: !!prog.reachedEnd });
    }
  }

  // 처음 한 번만: 현재 몇 바퀴인지 학생이 직접 입력
  function askCycleIfNeeded() {
    if (PREVIEW) return Promise.resolve();                     // 미리보기: 묻지도, 저장하지도 않음
    if (SHARED) { if (!prog || typeof prog.cycle !== 'number') prog = freshProg(); return Promise.resolve(); }   // 공용 계정: 묻지 않고 1바퀴로 시작
    if (!progReadOk) return Promise.resolve();                 // 기록을 못 읽었으면 묻지 않음 (기존 기록 보호)
    if (prog && typeof prog.cycle === 'number') return Promise.resolve();
    let cycleDone; const cyclePromise = new Promise(r => { cycleDone = r; });
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(36,31,94,.88);display:flex;align-items:center;justify-content:center;padding:20px;';
    ov.innerHTML = '<div style="background:#fffdf8;border-radius:20px;padding:28px 22px;max-width:340px;width:100%;text-align:center;font-family:Jua,sans-serif;color:#241f5e">'
      + '<p id="cy-msg" style="font-size:20px;line-height:1.5;margin:0 0 16px"></p>'
      + '<input id="cy-in" type="number" inputmode="numeric" min="1" max="10" placeholder="1 ~ 10" style="width:100%;font-size:28px;text-align:center;padding:10px;border-radius:12px;border:2px solid #cdeaff;outline:none;font-family:inherit;box-sizing:border-box">'
      + '<p id="cy-err" style="color:#e0483e;font-size:14px;min-height:20px;margin:8px 0 4px"></p>'
      + '<button id="cy-ok" style="width:100%;padding:12px;border:none;border-radius:12px;background:#241f5e;color:#fff;font-size:17px;font-family:inherit">확인</button>'
      + '</div>';
    document.body.appendChild(ov);
    ov.querySelector('#cy-msg').textContent = `${studentName} 학생! 현재 DK 몇 바퀴인지 입력하세요! (숫자만)`;
    const input = ov.querySelector('#cy-in');
    const err = ov.querySelector('#cy-err');
    const ok = ov.querySelector('#cy-ok');
    async function submit() {
      const v = input.value.trim();
      const n = Number(v);
      if (!/^\d+$/.test(v) || n < 1 || n > 10) { err.textContent = '1부터 10 사이의 숫자만 입력해 주세요.'; return; }
      ok.disabled = true; err.textContent = '';
      try {
        await db.collection('kv').doc(progDocId).set(
          { cycle: n, name: studentName, total: words.length, cycleSetAt: FV.serverTimestamp() }, { merge: true });
        prog = { cycle: n, maxIdx: -1, reachedEnd: false };
        ov.remove();
        cycleDone();
      } catch (e) {
        ok.disabled = false;
        err.textContent = '저장하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.';
      }
    }
    ok.addEventListener('click', submit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    return cyclePromise;
  }

  // ---------- 목록 화면 그리기 ----------
  function buildGrid(filterText) {
    gridContainer.innerHTML = '';
    alphaStrip.innerHTML = '';
    const q = norm((filterText || '').trim());
    const filtered = q ? words.filter(c => norm(nameOf(c)).includes(q)) : words;

    wordCountEl.textContent = q
      ? `검색 결과 ${filtered.length}개`
      : `전체 ${words.length}개 단어`;

    let lastLetter = null;
    const seenLetters = new Set();
    const frag = document.createDocumentFragment();

    filtered.forEach((code) => {
      const letter = (nameOf(code)[0] || code[0]).toUpperCase();   // 코드가 아니라 실제 단어의 첫 글자로 묶음
      if (letter !== lastLetter) {
        lastLetter = letter;
        const h = document.createElement('div');
        h.className = 'letter-heading';
        h.textContent = letter;
        h.id = 'letter-' + letter;
        frag.appendChild(h);
        seenLetters.add(letter);

        const wrap = document.createElement('div');
        wrap.className = 'grid';
        wrap.dataset.letter = letter;
        frag.appendChild(wrap);
      }
      const wrap = frag.lastChild;
      wrap.appendChild(makeCard(code));
    });

    gridContainer.appendChild(frag);

    // alphabet quick-nav (전체 목록일 때만 표시)
    if (!q) {
      [...seenLetters].forEach(letter => {
        const b = document.createElement('button');
        b.textContent = letter;
        b.addEventListener('click', () => {
          const target = document.getElementById('letter-' + letter);
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        alphaStrip.appendChild(b);
      });
    }
  }

  function makeCard(code) {
    const idx = words.indexOf(code);
    const card = document.createElement('div');
    card.className = 'word-card';

    const pic = document.createElement('img');
    pic.className = 'pic';
    pic.loading = 'lazy';
    pic.src = `assets/thumb/${code}.jpg`;
    pic.alt = nameOf(code);

    card.appendChild(pic);
    card.addEventListener('click', () => enterPlayer(idx));   // 클릭 순간에 전체화면 요청
    return card;
  }

  searchInput.addEventListener('input', () => buildGrid(searchInput.value));
  buildGrid('');

  // ---------- 재생 화면 ----------
  const CARD_W = 640, CARD_H = 330;          // 카드 이미지 원본 크기 (터치 좌표의 기준)
  let currentIndex = 0;
  let inPlayer = false;
  let wordDone = false;      // 이 카드에서 단어를 끝까지 들었는지
  let defDone = false;       // 이 카드에서 영영풀이를 끝까지 들었는지
  let defPlaying = false;    // 영영풀이가 재생 중인지 (재생 중에는 빨간 단어·그림 터치를 막음)
  function setDefPlaying(v) { defPlaying = v; document.body.classList.toggle('def-playing', v); }
  let motionPlaying = false; // 움직이는 그림(영상/효과음)이 지금 재생 중인지 (그림을 다시 터치하면 멈추기 위해)
  let motionDone = true;     // 이 카드에서 움직이는 그림(+효과음)을 끝까지 봤는지 (움직임이 없는 단어는 처음부터 true)
  let autoMode = false;      // 자동재생(예전 방식) 켜짐 여부
  let token = 0;             // 재생 세션 토큰 (끼어들기/뒤로가기 경쟁상태 방지)
  let timer = null;          // 단어→영영풀이 사이 대기
  let advanceTimer = null;   // 자동재생: 다음 단어로 넘어가기 대기
  let fsActive = false;
  let frameK = 1;            // 카드 1px(원본) = 화면 몇 px
  const viewStack = [];      // 지나온 카드 기록 (이전 버튼이 이 순서대로 되돌아감)
  const VIEW_STACK_MAX = 50;

  const setStatus = (t) => { statusPill.textContent = t; };

  // ----- 전체화면 / 가로모드 -----
  function showRotateHint() { rotateHint.classList.add('show'); }
  function lockLandscape() {
    try {
      if (screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(showRotateHint);
      } else { showRotateHint(); }
    } catch (e) { showRotateHint(); }
  }
  function requestFs() {
    const el = document.documentElement;
    try {
      const fn = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!fn) { showRotateHint(); return; }
      const p = fn.call(el, { navigationUI: 'hide' });
      if (p && p.then) p.then(lockLandscape).catch(showRotateHint);
      else lockLandscape();
    } catch (e) { showRotateHint(); }
  }
  function leaveFs() {
    fsActive = false;
    rotateHint.classList.remove('show');
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
    try {
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
      else if (document.webkitFullscreenElement && document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (e) {}
  }
  function onFsChange() {
    const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    if (on) { fsActive = true; }
    else if (fsActive) {           // 뒤로가기 등으로 전체화면이 풀림 → 목록으로
      fsActive = false;
      if (inPlayer) exitPlayer(false);
    }
    fitCard();
  }
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);

  // ----- 카드 크기 맞추기 (터치 영역이 그림과 정확히 겹치도록 크기를 직접 계산) -----
  function fitCard() {
    const w = cardStage.clientWidth - 16;
    const h = cardStage.clientHeight - 16;
    if (w <= 0 || h <= 0) return;
    frameK = Math.min(w / CARD_W, h / CARD_H);
    cardFrame.style.width = Math.floor(CARD_W * frameK) + 'px';
    cardFrame.style.height = Math.floor(CARD_H * frameK) + 'px';
  }
  // 크기가 바뀌면(PC에서는 스크롤바·창 크기 변화로 자주 발생) 팝업을 닫지 않고 새 크기에 맞춰 다시 배치
  let popupEntry = null;   // 지금 떠 있는 팝업(없으면 null)
  const refitAndRepop = () => { fitCard(); if (popupEntry) showPopup(popupEntry); };
  if (window.ResizeObserver) new ResizeObserver(refitAndRepop).observe(cardStage);
  window.addEventListener('resize', refitAndRepop);
  window.addEventListener('orientationchange', () => setTimeout(fitCard, 300));

  // ----- 오디오 제어 -----
  function stopAllAudio() {
    token++;
    clearTimeout(timer); timer = null;
    clearTimeout(advanceTimer); advanceTimer = null;
    [audioW, audioD, audioR, audioS, motionVideo].forEach(a => { try { a.pause(); } catch (e) {} });
    hideMotionVisual();
    motionPlaying = false;
    setDefPlaying(false);
    try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) {}
  }
  // 그림이 움직이는 중에 다시 터치하면 바로 멈추고, 원래 흐름(영영풀이 등)으로 이어감
  function stopMotion() {
    stopAllAudio();
    motionDone = true;
    afterPlay();
  }

  function hideMotionVisual() {
    motionVideo.classList.add('hidden');
    pulse.classList.add('hidden');
  }

  function playMp3(el, src, done, blockedMsg) {
    const my = token;
    el.onended = done;
    el.onerror = done;                       // 파일이 없어도 멈추지 않게
    el.src = src;
    el.currentTime = 0;
    const p = el.play();
    if (p && p.catch) p.catch(err => {
      if (my !== token) return;
      if (err && err.name === 'NotAllowedError') { if (el === audioD) setDefPlaying(false); setStatus(blockedMsg || '👆 화면을 한 번 터치해 주세요'); }   // 소리가 막혀서 재생이 안 된 경우엔 터치를 막지 않음
      else done();
    });
  }

  function playWord() {
    stopAllAudio();
    const my = token, code = words[currentIndex];
    setStatus('단어 읽는 중...');
    playMp3(audioW, `assets/audio/${code}_w.mp3`, () => {
      if (my !== token) return;
      wordDone = true;
      afterPlay();
    }, '👆 파란 단어를 터치하면 읽어줘요');
  }

  function playDef(byTouch) {
    stopAllAudio();
    setDefPlaying(true);
    const my = token, code = words[currentIndex];
    setStatus('영영풀이 읽는 중...');
    playMp3(audioD, `assets/audio/${code}_d.mp3`, () => {
      if (my !== token) return;
      setDefPlaying(false);
      defDone = true;
      // 학생이 직접 영영풀이를 눌러서 들은 경우: 단어·그림 움직임 자동재생은 건너뜀 (그림은 학생이 터치할 때만 움직임)
      if (byTouch === true) { wordDone = true; motionDone = true; }
      markLearned(code);          // 영영풀이를 끝까지 들었으면 (단어·그림 순서와 상관없이) 오늘 학습한 단어로 기록
      afterPlay();
    }, '👆 나팔 그림을 터치하면 읽어줘요');
  }

  // 그림 움직임 + 효과음 (원본 애니메이션 영상 / 효과음만 있는 단어는 그림 둘레가 콩닥콩닥)
  function playMotion() {
    const code = words[currentIndex], m = motion[code];
    if (!m) { motionDone = true; afterPlay(); return; }
    stopAllAudio();
    motionPlaying = true;
    const my = token;
    const done = () => {
      if (my !== token) return;
      motionPlaying = false;
      hideMotionVisual();
      motionDone = true;
      afterPlay();
    };
    setStatus('🔊 그림이 움직여요');
    if (m.t === 'v') {
      const url = `assets/ani/${code}.mp4`;
      motionVideo.onended = done;
      motionVideo.onerror = done;
      motionVideo.onplaying = () => { if (my === token) motionVideo.classList.remove('hidden'); };
      motionVideo.muted = false;
      if (motionVideo.getAttribute('src') !== url) motionVideo.src = url;
      else { try { motionVideo.currentTime = 0; } catch (e) {} }
      const p = motionVideo.play();
      if (p && p.catch) p.catch(err => {
        if (my !== token) return;
        if (err && err.name === 'NotAllowedError') {       // 소리 재생이 막혔으면 소리 없이라도 움직이게
          motionVideo.muted = true;
          setStatus('👆 그림을 터치하면 소리가 나요');
          const p2 = motionVideo.play();
          if (p2 && p2.catch) p2.catch(done);
        } else done();
      });
    } else {
      const h = hotspots[code];
      if (h && h.p) {
        const [x, y, w, hh] = h.p;
        pulse.style.left = (x / CARD_W * 100) + '%';
        pulse.style.top = (y / CARD_H * 100) + '%';
        pulse.style.width = (w / CARD_W * 100) + '%';
        pulse.style.height = (hh / CARD_H * 100) + '%';
        pulse.classList.remove('hidden');
      }
      playMp3(audioS, `assets/sfx/${code}.mp3`, done, '👆 그림을 터치하면 소리가 나요');
    }
  }

  // 다음 영상을 미리 받아 둠 (단어가 끝나고 곧바로 재생될 수 있게)
  function prepareMotion(code) {
    const m = motion[code];
    if (m && m.t === 'v') {
      const url = `assets/ani/${code}.mp4`;
      if (motionVideo.getAttribute('src') !== url) { motionVideo.src = url; try { motionVideo.load(); } catch (e) {} }
    }
  }

  // 어떤 소리가 끝날 때마다: 단어 → (그림 움직임+효과음) → 영영풀이 순서로 아직 안 한 게 있으면 이어서, 다 했으면 "완료" 처리
  function afterPlay() {
    const my = token;
    if (!wordDone) { playWord(); return; }
    const hasMotion = !!motion[words[currentIndex]];
    if (hasMotion && !motionDone) {
      setStatus('잠시 후 그림이 움직여요...');
      timer = setTimeout(() => { if (my === token) playMotion(); }, GAP_BEFORE_MOTION_MS);
      return;
    }
    if (!defDone) {
      setStatus('잠시 후 뜻풀이...');
      timer = setTimeout(() => { if (my === token) playDef(); }, hasMotion ? GAP_AFTER_MOTION_MS : GAP_AFTER_WORD_MS);
      return;
    }
    complete();
  }

  function complete() {
    markLearned(words[currentIndex]);             // 오늘 학습한 단어로 기록
    if (autoMode) {
      setStatus('잠시 후 다음 단어로...');
      const my = token;
      const wait = popup.classList.contains('hidden') ? GAP_AFTER_DEF_MS : 5000; // 그림 팝업이 떠 있으면 조금 더 기다림
      clearTimeout(advanceTimer);
      advanceTimer = setTimeout(() => { if (my === token && inPlayer) goNext(); }, wait);
    } else {
      setStatus('다 읽었어요! ▶ 다음을 눌러요');
    }
  }

  // ----- 빨간 단어: 읽어주고 + 그림 팝업 -----
  function speak(text, done, fallbackCode) {
    const my = token;
    const fallback = () => {
      if (fallbackCode) playMp3(audioR, `assets/audio/${fallbackCode}_w.mp3`, done);
      else setTimeout(done, 500);
    };
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') { fallback(); return; }
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US';
      u.rate = 0.85;
      const voices = speechSynthesis.getVoices ? speechSynthesis.getVoices() : [];
      const v = voices.find(x => /^en[-_]US/i.test(x.lang)) || voices.find(x => /^en/i.test(x.lang));
      if (v) u.voice = v;
      let fired = false;
      const fin = () => { if (fired) return; fired = true; if (my === token) done(); };
      u.onend = fin; u.onerror = fin;
      setTimeout(fin, 6000);                 // 일부 기기에서 onend가 안 오는 경우 대비
      setTimeout(() => { if (my === token) speechSynthesis.speak(u); }, 60);
    } catch (e) { fallback(); }
  }

  function playRed(entry) {
    stopAllAudio();
    const my = token;
    const text = entry[0], codes = entry[5];
    setStatus(`“${text}” 읽는 중...`);
    showPopup(entry);
    const done = () => { if (my === token) afterPlay(); };
    const first = codes[0];
    const exact = first && hotspots[first] && hotspots[first].w === text;
    const rkey = text.toLowerCase().replace(/[^a-z]/g, '');
    if (exact) playMp3(audioR, `assets/audio/${first}_w.mp3`, done);              // 카드에 있는 단어 → 녹음된 발음
    else if (redAudio.has(rkey)) playMp3(audioR, `assets/audio/red/${rkey}.mp3`, done); // 복수형·활용형 등 → 녹음된 발음
    else speak(text, done, first);                                                // 녹음이 없는 것만 TTS
  }

  function hidePopup() { popupEntry = null; popup.classList.add('hidden'); popup.innerHTML = ''; }

  function showPopup(entry) {
    const codes = entry[5];
    if (!codes || !codes.length) { hidePopup(); return; }
    popup.innerHTML = '';
    const maxW = Math.min(150, CARD_W * frameK * 0.26);
    const maxH = Math.min(115, CARD_H * frameK * 0.36);
    codes.forEach(code => {
      const h = hotspots[code];
      if (!h) return;
      const p = h.q || h.p || [0, 0, CARD_W, CARD_H];     // q = 팝업용 그림 영역(글씨가 안 섞이게 따로 지정), 없으면 기존 그림 영역
      const sc = Math.min(maxW / p[2], maxH / p[3], 2);
      const item = document.createElement('button');
      item.className = 'pop-item';
      const pic = document.createElement('div');
      pic.className = 'pop-pic';
      pic.style.width = Math.round(p[2] * sc) + 'px';
      pic.style.height = Math.round(p[3] * sc) + 'px';
      pic.style.backgroundImage = `url(assets/img/${code}.jpg)`;
      pic.style.backgroundSize = `${CARD_W * sc}px ${CARD_H * sc}px`;
      pic.style.backgroundPosition = `${-p[0] * sc}px ${-p[1] * sc}px`;
      const label = document.createElement('span');
      label.textContent = h.w + ' ▸';
      item.appendChild(pic); item.appendChild(label);
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = indexOfCode.get(code);
        if (idx !== undefined) startCard(idx);      // 그 단어가 메인인 화면으로 이동
      });
      popup.appendChild(item);
    });
    if (!popup.children.length) { hidePopup(); return; }
    popupEntry = entry;
    // 위치: 누른 단어 바로 아래 (자리가 없으면 위), 카드 안쪽으로 맞춤
    popup.style.visibility = 'hidden';
    popup.classList.remove('hidden');
    const fw = cardFrame.clientWidth, fh = cardFrame.clientHeight;
    const pw = popup.offsetWidth, ph = popup.offsetHeight;
    const cx = (entry[1] + entry[3] / 2) * frameK;
    let left = Math.max(4, Math.min(cx - pw / 2, fw - pw - 4));
    let top = (entry[2] + entry[4]) * frameK + 8;
    if (top + ph > fh - 4) top = entry[2] * frameK - ph - 8;
    top = Math.max(4, Math.min(top, fh - ph - 4));
    popup.style.left = left + 'px';
    popup.style.top = top + 'px';
    popup.style.visibility = '';
  }

  // 팝업 바깥을 누르면 닫기
  document.addEventListener('pointerdown', (e) => {
    if (!popup.classList.contains('hidden') && !popup.contains(e.target)) hidePopup();
  }, true);

  // ----- 카드 위 터치 영역 만들기 -----
  function addHotspot(box, padX, padY, cls, label, handler) {
    let [x, y, w, h] = box;
    let x0 = Math.max(0, x - padX), y0 = Math.max(0, y - padY);
    let x1 = Math.min(CARD_W, x + w + padX), y1 = Math.min(CARD_H, y + h + padY);
    const b = document.createElement('button');
    b.className = 'hs ' + cls;
    b.setAttribute('aria-label', label);
    b.style.left = (x0 / CARD_W * 100) + '%';
    b.style.top = (y0 / CARD_H * 100) + '%';
    b.style.width = ((x1 - x0) / CARD_W * 100) + '%';
    b.style.height = ((y1 - y0) / CARD_H * 100) + '%';
    b.addEventListener('click', handler);
    hsLayer.appendChild(b);
  }

  function renderHotspots(code) {
    hsLayer.innerHTML = '';
    const h = hotspots[code];
    if (!h) return;
    if (motion[code] && h.p) addHotspot(h.p, 4, 4, 'pic', '그림 다시 보기', () => { if (defPlaying) return; if (motionPlaying) stopMotion(); else playMotion(); });   // 그림을 터치하면 움직임+효과음 다시
    addHotspot(h.t, 6, 6, 'blue', '단어 다시 듣기', () => playWord());
    addHotspot(h.d, 0, 3, 'def', '영영풀이 다시 듣기', () => playDef(true));
    h.r.forEach(entry => {
      addHotspot([entry[1], entry[2], entry[3], entry[4]], 3, 5, 'red', entry[0], () => { if (!defPlaying) playRed(entry); });
    });
  }

  // ----- 카드 시작 / 이동 -----
  function preloadImage(code) {
    const img = new Image();
    img.src = `assets/img/${code}.jpg`;
  }

  function startCard(idx, remember = true) {
    stopAllAudio();
    hidePopup();
    // 지금 보던 카드를 기록해 둠 (다음 버튼·빨간 단어 팝업 이동 때). 이전 버튼으로 돌아갈 땐 기록하지 않음
    if (remember && idx !== currentIndex) {
      viewStack.push(currentIndex);
      if (viewStack.length > VIEW_STACK_MAX) viewStack.shift();
    }
    currentIndex = idx;
    wordDone = false;
    defDone = false;
    const code = words[idx];
    motionDone = !motion[code];
    progressLabel.textContent = `${idx + 1} / ${words.length}`;
    cardImage.src = `assets/img/${code}.jpg`;
    cardImage.alt = nameOf(code);
    renderHotspots(code);
    fitCard();
    preloadImage(words[(idx + 1) % words.length]);
    prepareMotion(code);
    playWord();
  }

  const goNext = () => { const n = (currentIndex + 1) % words.length; startCard(n); trackProgress(n); };
  // 이전: 방금 전에 보던 카드로 돌아감 (기록이 없으면 목록 순서상 바로 앞 단어)
  const goPrev = () => {
    if (viewStack.length) startCard(viewStack.pop(), false);
    else startCard((currentIndex - 1 + words.length) % words.length, false);
  };

  nextBtn.addEventListener('click', () => { goNext(); });   // 재생 중이어도 항상 눌러서 다음 단어로 넘어갈 수 있음
  prevBtn.addEventListener('click', goPrev);

  // ----- 자동재생 버튼 (켜면 예전처럼 알아서 다음 단어로) -----
  function updateAutoBtn() {
    autoBtn.classList.toggle('on', autoMode);
    autoBtn.textContent = autoMode ? '■ 자동재생 끄기' : '▶ 자동재생';
  }
  autoBtn.addEventListener('click', () => {
    autoMode = !autoMode;
    updateAutoBtn();
    if (autoMode) {
      if (wordDone && defDone) complete();      // 이미 다 읽은 상태면 바로 다음으로 진행 예약
    } else {
      clearTimeout(advanceTimer); advanceTimer = null;
      if (wordDone && defDone) setStatus('다 읽었어요! ▶ 다음을 눌러요');
      if (daily.pending) showDoneModal();
    }
  });

  // ----- 들어가기 / 나가기 -----
  function enterPlayer(idx) {
    inPlayer = true;
    autoMode = false;
    updateAutoBtn();
    requestFs();                                   // 터치한 순간 전체화면 + 가로모드 요청
    listView.classList.add('hidden');
    playerView.classList.remove('hidden');
    history.pushState({ view: 'player' }, '', '#play');
    viewStack.length = 0;
    startCard(idx, false);
    trackProgress(idx);
  }

  function exitPlayer(fromPopstate) {
    if (!inPlayer) return;
    inPlayer = false;
    stopAllAudio();
    hidePopup();
    if (daily.pending) setTimeout(showDoneModal, 150);
    playerView.classList.add('hidden');
    listView.classList.remove('hidden');
    leaveFs();
    if (!fromPopstate && location.hash === '#play') history.back();
  }

  backBtn.addEventListener('click', () => exitPlayer(false));
  window.addEventListener('popstate', () => { if (inPlayer) exitPlayer(true); });


  // ================= 오늘의 학습 목표 · My DK · 퀴즈 =================
  const myDkBtn = document.getElementById('mydk-btn');
  const goalPill = document.getElementById('goal-pill');
  const GOALS = [10, 20, 30, 40, 50];
  const QUIZ_N = 5;      // 오늘 학습 퀴즈 문제 수
  const GAME_N = 20;     // My DK Game 문제 수
  const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const localKey = 'dk_daily_' + (studentId || '');
  // batches: 목표를 달성할 때마다 쌓이는 회차 기록. [시작, 끝] = 오늘 학습한 단어 목록(codes)에서의 위치
  // (예: 목표 10개로 아침·점심·저녁에 10개씩 하면 [0,10], [10,20], [20,30])
  const daily = { goal: 0, date: todayStr(), codes: [], batches: [], lastEnd: 0, pending: false };

  (function loadDaily() {
    let loc = null;
    try { loc = JSON.parse(storeGet(localKey) || 'null'); } catch (e) {}
    const t = todayStr(), p = prog || {};
    daily.goal = GOALS.includes(p.dailyGoal) ? p.dailyGoal : (loc && GOALS.includes(loc.goal) ? loc.goal : 0);
    const set = new Set();
    if (p.todayDate === t && Array.isArray(p.todayCodes)) p.todayCodes.forEach(c => set.add(c));
    if (loc && loc.date === t && Array.isArray(loc.codes)) loc.codes.forEach(c => set.add(c));
    daily.codes = [...set].filter(c => indexOfCode.has(c));
    const fromServer = (p.todayDate === t && Array.isArray(p.todayBatches)) ? p.todayBatches : [];
    const fromLocal = (loc && loc.date === t && Array.isArray(loc.batches)) ? loc.batches : [];
    const raw = fromLocal.length > fromServer.length ? fromLocal : fromServer;
    daily.batches = raw.map(x => String(x).split('-').map(Number))
      .filter(r => r.length === 2 && r[1] > r[0] && r[1] <= daily.codes.length);
    // 예전 버전(하루 한 번 완료 표시) 기록과 호환
    if (!daily.batches.length && daily.goal && daily.codes.length >= daily.goal
        && (p.celebratedDate === t || (loc && loc.date === t && loc.celebrated))) {
      daily.batches = [[daily.codes.length - daily.goal, daily.codes.length]];
    }
    daily.lastEnd = daily.batches.length ? daily.batches[daily.batches.length - 1][1] : 0;
  })();

  // 공용 계정은 오늘 기록도 서버·이 기기에서 받아오지 않고, 목표만 30단어로 고정합니다 (화면을 보는 동안만 쌓임)
  if (SHARED) { daily.goal = SHARED_GOAL; daily.date = todayStr(); daily.codes = []; daily.batches = []; daily.lastEnd = 0; daily.pending = false; }

  // 퀴즈 범위: 선택한 회차에서 학습한 단어만
  function batchPool(i) {
    rollDay();
    const b = daily.batches[i];
    return b ? daily.codes.slice(b[0], b[1]) : [];
  }

  function saveDaily(extra) {
    const bs = daily.batches.map(b => b[0] + '-' + b[1]);
    queueSave(Object.assign({
      dailyGoal: daily.goal, todayDate: daily.date, todayCodes: daily.codes.slice(), todayBatches: bs,
    }, extra || {}));
    try { storeSet(localKey, JSON.stringify({ goal: daily.goal, date: daily.date, codes: daily.codes, batches: bs })); } catch (e) {}
  }
  function rollDay() {
    const t = todayStr();
    if (daily.date !== t) { daily.date = t; daily.codes = []; daily.batches = []; daily.lastEnd = 0; }
  }
  function updateMyDkBtn() {
    rollDay();
    const inB = daily.goal ? Math.min(Math.max(daily.codes.length - daily.lastEnd, 0), daily.goal) : 0;
    myDkBtn.innerHTML = '<span class="mydk-t">My DK</span>'
      + (daily.goal ? '<span class="mydk-c">' + inB + '/' + daily.goal + '</span>' : '');
    // 단어 학습 화면 상단의 목표 개수 표시 (보기만 할 뿐, 자동재생에는 영향 없음)
    if (!daily.goal) goalPill.classList.add('hidden');
    else {
      const fresh = daily.batches.length > 0 && inB === 0;     // 방금 한 회차를 끝낸 상태
      goalPill.classList.remove('hidden');
      goalPill.classList.toggle('done', fresh);
      goalPill.textContent = '목표 ' + inB + '/' + daily.goal + (daily.batches.length ? ' · ' + daily.batches.length + '회 완료' : '');
    }
  }
  updateMyDkBtn();

  // 카드 하나를 끝까지 학습하면(단어→영영풀이까지) 오늘 학습한 단어로 기록하고, 목표 개수가 찰 때마다 한 회차 완료
  function markLearned(code) {
    rollDay();
    if (!daily.codes.includes(code)) { daily.codes.push(code); saveDaily(); }
    updateMyDkBtn();
    if (daily.goal && daily.codes.length - daily.lastEnd >= daily.goal) {
      const end = daily.codes.length;
      daily.batches.push([end - daily.goal, end]); daily.lastEnd = end;
      saveDaily(); updateMyDkBtn();
      // 관리자 주간 현황용: 오늘 몇 번째 목표를 마쳤는지(학습 완료 횟수 · 완료 단어 수)
      progAppend('learnHistory', { day: todayStr(), t: clockStr(), n: daily.goal, batch: daily.batches.length });
      // 자동재생 중에는 끊지 않고 계속 재생 → 자동재생을 끄거나 목록으로 나갈 때 안내를 띄움
      if (inPlayer && autoMode) daily.pending = true; else showDoneModal();
    }
  }


  // ----- 공통 팝업 틀 -----
  function makeOverlay() {
    const ov = document.createElement('div');
    ov.className = 'dk-ov';
    document.body.appendChild(ov);
    return ov;
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function goalChips(current, onPick) {
    const wrap = el('div', 'dk-chips');
    GOALS.forEach(g => {
      const b = el('button', 'dk-chip' + (g === current ? ' on' : ''), g + '개');
      b.type = 'button';
      b.addEventListener('click', () => {
        wrap.querySelectorAll('.dk-chip').forEach(x => x.classList.remove('on'));
        b.classList.add('on');
        onPick(g);
      });
      wrap.appendChild(b);
    });
    return wrap;
  }

  // 처음 한 번: 하루 목표 고르기 (고를 때까지 닫을 수 없음)
  function askGoalIfNeeded() {
    if (SHARED) { daily.goal = SHARED_GOAL; updateMyDkBtn(); return; }    // 공용 계정: 묻지 않고 항상 30단어
    if (PREVIEW) { if (!daily.goal) { daily.goal = GOALS[0]; updateMyDkBtn(); } return; }   // 미리보기: 고르는 창 없이 10개로 시작
    if (daily.goal) return;
    const ov = makeOverlay();
    const box = el('div', 'dk-box');
    box.appendChild(el('p', 'dk-title', '하루에 몇 단어씩 학습할 계획이에요?'));
    box.appendChild(el('p', 'dk-sub', '나중에 오른쪽 위 My DK에서 바꿀 수 있어요'));
    let sel = 0;
    const ok = el('button', 'dk-btn', '확인');
    ok.disabled = true;
    box.appendChild(goalChips(0, g => { sel = g; ok.disabled = false; }));
    ok.addEventListener('click', () => {
      if (!sel) return;
      daily.goal = sel; saveDaily(); updateMyDkBtn(); ov.remove();
    });
    box.appendChild(ok);
    ov.appendChild(box);
  }

  // 퀴즈 게임용 묶음 (글자 구간). 마지막에 전체 랜덤 추가
  const GAME_RANGES = [['A', 'B'], ['C', 'C'], ['D', 'F'], ['G', 'K'], ['L', 'O'], ['P', 'R'], ['S', 'S'], ['T', 'Z']];
  function buildGameGroups() {
    const first = (c) => (nameOf(c)[0] || '?').toUpperCase();
    const groups = GAME_RANGES.map(([a, b]) => ({
      label: a === b ? a : a + '~' + b,
      codes: words.filter(c => { const L = first(c); return L >= a && L <= b; }),
    }));
    groups.push({ label: '전체 랜덤', codes: words.slice() });
    return groups;
  }
  const gameGroups = buildGameGroups();

  // My DK 창: 사이클(수정 불가) · 하루 학습 단어(수정) · 오늘 진행 · Game
  function openMyDk() {
    rollDay();
    const ov = makeOverlay();
    const box = el('div', 'dk-box dk-left');
    ov.appendChild(box);
    let editing = false;

    function render() {
      rollDay();
      box.innerHTML = '';
      const close = el('button', 'dk-x', '✕');
      close.addEventListener('click', () => ov.remove());
      box.appendChild(close);

      // 1) My DK Cycle
      const r1 = el('div', 'dk-row');
      r1.appendChild(el('span', 'dk-label', 'My DK Cycle'));
      r1.appendChild(el('span', 'dk-value', (prog && typeof prog.cycle === 'number' ? prog.cycle : '-') + ' cycles'));
      box.appendChild(r1);
      box.appendChild(el('p', 'dk-small', '수정을 원하면 관리자에게 문의하세요'));

      // 2) 하루 학습 단어
      const r2 = el('div', 'dk-row');
      r2.appendChild(el('span', 'dk-label', '하루 학습 단어 :'));
      if (SHARED) {
        // 공용 계정: 목표는 30단어로 고정 (바꿀 수 없음)
        r2.appendChild(el('span', 'dk-value', SHARED_GOAL + '단어 (센터 공용 고정)'));
        box.appendChild(r2);
      } else if (!editing) {
        r2.appendChild(el('span', 'dk-value', daily.goal + '단어'));
        const eb = el('button', 'dk-mini', '수정');
        eb.addEventListener('click', () => { editing = true; render(); });
        r2.appendChild(eb);
        box.appendChild(r2);
      } else {
        box.appendChild(r2);
        const er = el('div', 'dk-row dk-edit');
        const sel = el('select', 'dk-select');
        GOALS.forEach(g => { const o = el('option', null, g + '단어'); o.value = g; if (g === daily.goal) o.selected = true; sel.appendChild(o); });
        const okb = el('button', 'dk-mini on', '확인');
        okb.addEventListener('click', () => {
          daily.goal = Number(sel.value); saveDaily(); updateMyDkBtn(); editing = false; render();
        });
        const cb = el('button', 'dk-mini', '취소');
        cb.addEventListener('click', () => { editing = false; render(); });
        er.appendChild(sel); er.appendChild(okb); er.appendChild(cb);
        box.appendChild(er);
      }

      // 이번 목표 진행 + 회차별 퀴즈
      const n = daily.codes.length, g = daily.goal;
      const inB = Math.min(Math.max(n - daily.lastEnd, 0), g);
      box.appendChild(el('p', 'dk-sub', `이번 목표 ${inB}/${g}개 · 오늘 총 ${n}개 · 목표 달성 ${daily.batches.length}회`));
      const bar = el('div', 'dk-bar'); const fill = el('i'); bar.appendChild(fill);
      fill.style.width = Math.min(100, g ? inB / g * 100 : 0) + '%';
      box.appendChild(bar);
      if (daily.batches.length) {
        box.appendChild(el('p', 'dk-label', '목표 달성 퀴즈'));
        const qr = el('div', 'dk-row dk-edit');
        const qs = el('select', 'dk-select');
        for (let i = daily.batches.length - 1; i >= 0; i--) {
          const b = daily.batches[i];
          const o = el('option', null, `${i + 1}회차 (오늘 ${b[0] + 1}~${b[1]}번째 단어)`); o.value = i; qs.appendChild(o);
        }
        qs.value = String(daily.batches.length - 1);
        const qb = el('button', 'dk-mini on', '퀴즈 풀러 가기');
        qb.addEventListener('click', () => { ov.remove(); startQuiz(batchPool(Number(qs.value)), true); });
        qr.appendChild(qs); qr.appendChild(qb); box.appendChild(qr);
      }
      // 오늘 학습한 단어 목록 (회차별로 구분)
      if (n > 0) {
        const lb = el('button', 'dk-mini', '오늘 학습한 단어 보기 (' + n + '개)');
        const lst = el('div', 'dk-list hidden');
        const line = (title, list) => {
          const d = el('div', 'dk-batch'); d.appendChild(el('b', null, title + ' '));
          d.appendChild(document.createTextNode(list.map(nameOf).join(', '))); lst.appendChild(d);
        };
        daily.batches.forEach((b, i) => line((i + 1) + '회차', daily.codes.slice(b[0], b[1])));
        const rest = daily.codes.slice(daily.lastEnd);
        if (rest.length) line('진행 중', rest);
        lb.addEventListener('click', () => lst.classList.toggle('hidden'));
        box.appendChild(lb); box.appendChild(lst);
      }

      // 3) Game
      box.appendChild(el('div', 'dk-hr'));
      box.appendChild(el('p', 'dk-label', 'Game'));
      const gr = el('div', 'dk-row dk-edit');
      const gs = el('select', 'dk-select');
      gameGroups.forEach((gp, i) => { const o = el('option', null, `${gp.label}  (${gp.codes.length}단어)`); o.value = i; gs.appendChild(o); });
      gs.value = String(gameSel);
      gs.addEventListener('change', () => { gameSel = Number(gs.value); });
      const gb = el('button', 'dk-mini on', '게임 시작');
      gb.addEventListener('click', () => { ov.remove(); startQuiz(gameGroups[Number(gs.value)].codes.slice(), false, GAME_N); });
      gr.appendChild(gs); gr.appendChild(gb);
      box.appendChild(gr);
    }
    render();
  }
  let gameSel = 0;
  myDkBtn.addEventListener('click', openMyDk);
  goalPill.addEventListener('click', () => { if (daily.batches.length) showDoneModal(); });

  // 목표를 채울 때마다(회차마다) 나오는 안내: 방금 끝낸 회차의 단어로 퀴즈
  function showDoneModal() {
    daily.pending = false;
    if (!daily.batches.length) return;
    stopAllAudio();
    const idx = daily.batches.length - 1, size = batchPool(idx).length;
    const ov = makeOverlay();
    const box = el('div', 'dk-box');
    box.appendChild(el('div', 'dk-emoji', '🎉'));
    box.appendChild(el('p', 'dk-title', '목표 학습 완료!'));
    box.appendChild(el('p', 'dk-sub', `${idx + 1}번째 목표 · ${size}개 단어를 학습했어요`));
    const go = el('button', 'dk-btn', '퀴즈 풀러 가기');
    go.addEventListener('click', () => { ov.remove(); startQuiz(batchPool(idx), true); });
    const later = el('button', 'dk-btn ghost', '나중에 할게요');
    later.addEventListener('click', () => ov.remove());
    box.appendChild(go); box.appendChild(later);
    ov.appendChild(box);
  }

  // ----- 퀴즈 문제 만들기 -----
  const shuffle = (a) => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const HOMO = [['right', 'write'], ['sea', 'see'], ['read', 'red'], ['flour', 'flower'], ['meet', 'meat'], ['pair', 'pear'],
    ['night', 'knight'], ['hair', 'hare'], ['deer', 'dear'], ['tail', 'tale'], ['bee', 'be'], ['rose', 'rows'], ['sew', 'so'],
    ['one', 'won'], ['eye', 'i'], ['tea', 'tee'], ['hole', 'whole'], ['wood', 'would'], ['whale', 'wail'], ['wait', 'weight']];
  const sameSound = (a, b) => { a = a.toLowerCase(); b = b.toLowerCase(); return HOMO.some(g => g.includes(a) && g.includes(b)); };
  const LET = 'abcdefghijklmnopqrstuvwxyz'.split('');

  function spellQ(code) {
    const w = nameOf(code);
    if (!/^[a-z]{3,}$/i.test(w)) return null;
    const lw = w.toLowerCase();
    const len = lw.length <= 4 ? 1 : (Math.random() < 0.5 ? 1 : 2);
    const start = 1 + Math.floor(Math.random() * (lw.length - len));    // 첫 글자는 남겨둠
    const ans = lw.substr(start, len);
    const isV = (c) => 'aeiou'.includes(c);
    const similar = (c) => pick((isV(c) ? 'aeiou' : 'bcdfghjklmnpqrstvwxyz').split('').filter(x => x !== c));
    const opts = new Set([ans]);
    for (let g = 0; opts.size < 4 && g < 80; g++) {
      let d;
      if (len === 1) d = Math.random() < 0.7 ? similar(ans) : pick(LET);
      else {
        const r = Math.random();
        if (r < 0.3 && ans[0] !== ans[1]) d = ans[1] + ans[0];
        else if (r < 0.65) d = similar(ans[0]) + ans[1];
        else d = ans[0] + similar(ans[1]);
      }
      opts.add(d);
    }
    // 그림 힌트: 카드 전체(단어 글씨가 보임)가 아니라 '그림 부분'만 잘라서 보여줌.
    // 그림 영역이 제목·영문풀이 글씨와 겹치는 카드는 그림 없이 소리 힌트만 사용
    const hs = hotspots[code], p = hs && (hs.q || hs.p);
    const hit = (a, b) => Math.min(a[0] + a[2], b[0] + b[2]) > Math.max(a[0], b[0]) && Math.min(a[1] + a[3], b[1] + b[3]) > Math.max(a[1], b[1]);
    const textBoxes = hs ? [hs.t, hs.d].concat((hs.r || []).map(e => e.slice(1, 5))).filter(Boolean) : [];
    const pic = (p && (hs.q || !textBoxes.some(b => hit(p, b)))) ? p : null;   // q가 있으면 글씨가 없는 영역이라 그대로 사용
    return { type: 'spell', code, word: lw, start, len, ans, pic, opts: shuffle([...opts]) };
  }

  function listenQ(code) {
    const w = nameOf(code);
    const all = [...new Set(words.map(nameOf))].filter(n => n.toLowerCase() !== w.toLowerCase() && !sameSound(n, w));
    const near = shuffle(all.filter(n => Math.abs(n.length - w.length) <= 2));
    const ds = [];
    const sameFirst = near.find(n => n[0].toLowerCase() === w[0].toLowerCase());
    if (sameFirst) ds.push(sameFirst);
    for (const n of near.concat(shuffle(all))) { if (ds.length >= 3) break; if (!ds.includes(n)) ds.push(n); }
    return { type: 'listen', code, ans: w, opts: shuffle([w, ...ds]) };
  }

  let redPool = null;
  function redQ(code) {
    const h = hotspots[code];
    if (!h || !h.r || !h.r.length) return null;
    if (!redPool) redPool = [...new Set(Object.values(hotspots).flatMap(v => (v.r || []).map(e => e[0])))];
    const ent = pick(h.r), text = ent[0], lt = text.toLowerCase();
    const boxes = h.r.filter(e => e[0].toLowerCase() === lt).map(e => [e[1], e[2], e[3], e[4]]);
    const own = shuffle(h.r.map(e => e[0]).filter(t => t.toLowerCase() !== lt));
    const ds = own.slice(0, 1);
    const far = shuffle(redPool.filter(t => t.toLowerCase() !== lt && Math.abs(t.length - text.length) <= 3));
    for (const t of far) { if (ds.length >= 3) break; if (!ds.some(x => x.toLowerCase() === t.toLowerCase())) ds.push(t); }
    return { type: 'red', code, ans: text, boxes, opts: shuffle([text, ...ds]) };
  }

  function buildQuiz(poolCodes, count) {
    const pool = shuffle(poolCodes.slice());
    const qs = [], used = {};
    for (let i = 0; i < count; i++) {
      const code = pool[i % pool.length];
      let q = null;
      for (const t of shuffle(['spell', 'listen', 'red'])) {
        if ((used[code] || []).includes(t)) continue;
        q = t === 'spell' ? spellQ(code) : t === 'listen' ? listenQ(code) : redQ(code);
        if (q) { (used[code] = used[code] || []).push(t); break; }
      }
      qs.push(q || listenQ(code));
    }
    return qs;
  }

  // ----- 퀴즈 화면 -----
  function startQuiz(pool, saveResult, count, presetQs) {
    count = count || QUIZ_N;                     // 오늘 퀴즈 5문제, Game은 20문제
    if (!pool || !pool.length) return;
    stopAllAudio(); autoMode = false; updateAutoBtn(); clearTimeout(advanceTimer); advanceTimer = null;
    const qa = new Audio();
    const playQ = (src) => { try { qa.pause(); qa.src = src; qa.currentTime = 0; const p = qa.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {} };
    const ov = makeOverlay(); ov.classList.add('quiz');
    const qs = presetQs ? presetQs.map(q => Object.assign({}, q, { opts: shuffle(q.opts) })) : buildQuiz(pool, count);
    const wrong = [];      // 이번 판에서 틀린 문제
    const isRetry = !!presetQs;   // '틀린 문제 다시 풀기'는 기록(푼 개수/맞힌 개수)에 넣지 않음
    let qi = 0, score = 0, answered = 0, savedAnswered = 0, savedScore = 0;
    // 푼 문제 수 / 맞힌 문제 수를 '가장 최근 하루' 기준으로 저장 (오늘 퀴즈 + Game 합산, 중간에 닫아도 푼 만큼 반영)
    // 날짜가 바뀌면 새로 0부터 시작하고, 같은 날이면 계속 더함
    function commit() {
      const dS = answered - savedAnswered, dC = score - savedScore;
      if (memOnly()) return;                                     // 미리보기·공용 계정: 퀴즈 결과를 저장하지 않음
      if (dS <= 0 || !progDocId || isRetry) return;
      savedAnswered = answered; savedScore = score;
      const ref = db.collection('kv').doc(progDocId);
      const day = todayStr();
      db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const d = snap.exists ? snap.data() : {};
        const sameDay = d.quizDay === day;
        tx.set(ref, {
          name: studentName, total: words.length, updatedAt: FV.serverTimestamp(),
          quizDay: day,
          quizDaySolved: (sameDay ? (d.quizDaySolved || 0) : 0) + dS,
          quizDayCorrect: (sameDay ? (d.quizDayCorrect || 0) : 0) + dC,
        }, { merge: true });
      }).catch(() => { savedAnswered -= dS; savedScore -= dC; });
    }
    const closeQuiz = () => { commit(); try { qa.pause(); } catch (e) {} ov.remove(); };
    // 한 판을 끝까지 풀었을 때 그 회차의 점수를 날짜별로 남깁니다 (관리자 주간 현황용).
    //  '틀린 문제 다시 풀기'는 새 회차로 세지 않습니다.
    let runSaved = false;
    function recordRun() {
      if (runSaved || isRetry) return;
      runSaved = true;
      progAppend('quizHistory', {
        day: todayStr(), t: clockStr(),
        kind: (count >= GAME_N ? 'game' : 'quiz'),
        n: qs.length, right: score,
      });
    }

    function speaker(src, big) {
      const b = el('button', 'qz-spk' + (big ? ' big' : ''), '🔊');
      b.type = 'button'; b.setAttribute('aria-label', '다시 듣기');
      b.addEventListener('click', () => playQ(src));
      return b;
    }

    function render() {
      ov.innerHTML = '';
      const q = qs[qi];
      const box = el('div', 'qz');
      const head = el('div', 'qz-head');
      head.appendChild(el('span', 'qz-num', `퀴즈 ${qi + 1} / ${qs.length}`));
      const x = el('button', 'dk-x qz-x', '✕'); x.addEventListener('click', closeQuiz);
      head.appendChild(x);
      box.appendChild(head);

      const msg = el('p', 'qz-msg');
      const next = el('button', 'dk-btn hidden', qi === qs.length - 1 ? '결과 보기' : '다음 ▶');
      next.addEventListener('click', () => { qi++; qi < qs.length ? render() : finish(); });
      let locked = false;

      function onPick(btn, val, ok, reveal) {
        if (locked) return; locked = true;
        answered++;
        optBtns.forEach(b => { b.disabled = true; if (b.dataset.v === q.ans) b.classList.add('ok'); });
        if (ok) { score++; msg.textContent = '정답이에요! 👏'; msg.className = 'qz-msg good'; }
        else { wrong.push(q); btn.classList.add('no'); msg.textContent = `아쉬워요! 정답은 "${q.ans}"`; msg.className = 'qz-msg bad'; }
        if (reveal) reveal();
        next.classList.remove('hidden');
      }

      const optBtns = [];
      const opts = el('div', 'qz-opts ' + (q.type === 'spell' ? 'row' : 'grid'));
      q.opts.forEach(v => {
        const b = el('button', 'qz-opt', v);
        b.type = 'button'; b.dataset.v = v;
        b.addEventListener('click', () => onPick(b, v, v === q.ans, q.type === 'spell' ? fillBlank : null));
        optBtns.push(b); opts.appendChild(b);
      });

      let fillBlank = null;
      if (q.type === 'spell') {
        box.appendChild(el('p', 'qz-q', q.pic ? '그림을 보고 빈칸에 들어갈 철자를 골라요' : '소리를 듣고 빈칸에 들어갈 철자를 골라요'));
        if (q.pic) {
          const [px, py, pw, ph] = q.pic;
          let ch = 150, cw = ch * pw / ph;
          if (cw > 300) { cw = 300; ch = cw * ph / pw; }
          const crop = el('div', 'qz-crop');
          crop.style.width = cw + 'px'; crop.style.height = ch + 'px';
          const img = el('img'); img.src = `assets/img/${q.code}.jpg`; img.alt = ''; img.draggable = false;
          img.style.width = (CARD_W / pw * 100) + '%';
          img.style.left = (-px / pw * 100) + '%';
          img.style.top = (-py / ph * 100) + '%';
          crop.appendChild(img);
          box.appendChild(crop);
        }
        const wd = el('div', 'qz-word');
        const slot = el('span', 'qz-blank', '');
        slot.style.minWidth = (q.len * 0.8 + 0.4) + 'em';
        for (let i = 0; i < q.word.length; i++) {
          if (i === q.start) { wd.appendChild(slot); i += q.len - 1; }
          else wd.appendChild(el('span', 'qz-l', q.word[i]));
        }
        fillBlank = () => { slot.textContent = q.ans; slot.classList.add('filled'); };
        box.appendChild(wd);
        box.appendChild(speaker(`assets/audio/${q.code}_w.mp3`, false));
        setTimeout(() => playQ(`assets/audio/${q.code}_w.mp3`), 250);
      } else if (q.type === 'listen') {
        box.appendChild(el('p', 'qz-q', '소리를 듣고 알맞은 단어를 골라요'));
        box.appendChild(speaker(`assets/audio/${q.code}_w.mp3`, true));
        setTimeout(() => playQ(`assets/audio/${q.code}_w.mp3`), 250);
      } else {
        box.appendChild(el('p', 'qz-q', '영영풀이를 듣고, 가려진 빨간 단어를 골라요'));
        const card = el('div', 'qz-card');
        const img = el('img'); img.src = `assets/img/${q.code}.jpg`; img.alt = ''; img.draggable = false;
        card.appendChild(img);
        q.boxes.forEach(([x0, y0, w0, h0]) => {
          const m = el('div', 'qz-mask');
          const px = 3, py = 4;
          m.style.left = ((x0 - px) / CARD_W * 100) + '%';
          m.style.top = ((y0 - py) / CARD_H * 100) + '%';
          m.style.width = ((w0 + px * 2) / CARD_W * 100) + '%';
          m.style.height = ((h0 + py * 2) / CARD_H * 100) + '%';
          m.textContent = '?';
          card.appendChild(m);
        });
        box.appendChild(card);
        box.appendChild(speaker(`assets/audio/${q.code}_d.mp3`, false));
        fillBlank = null;
        const revealMasks = () => card.querySelectorAll('.qz-mask').forEach(m => m.remove());
        optBtns.forEach(b => b.addEventListener('click', revealMasks));
        setTimeout(() => playQ(`assets/audio/${q.code}_d.mp3`), 250);
      }
      box.appendChild(opts);
      box.appendChild(msg);
      box.appendChild(next);
      ov.appendChild(box);
    }

    function finish() {
      try { qa.pause(); } catch (e) {}
      commit();
      recordRun();
      ov.innerHTML = '';
      const box = el('div', 'qz res');
      box.appendChild(el('div', 'dk-emoji', score >= 4 ? '🏆' : score >= 2 ? '👍' : '💪'));
      box.appendChild(el('p', 'dk-title', isRetry ? `틀렸던 ${qs.length}문제 중 ${score}개 맞혔어요!` : `${qs.length}문제 중 ${score}개 맞혔어요!`));
      if (wrong.length) {
        const retry = el('button', 'dk-btn', `틀린 문제 다시 풀기 (${wrong.length}개)`);
        retry.addEventListener('click', () => { ov.remove(); startQuiz(pool, saveResult, count, wrong.slice()); });
        box.appendChild(retry);
      }
      const fresh = el('button', 'dk-btn' + (wrong.length ? ' ghost' : ''), '새로운 문제 풀기');
      fresh.addEventListener('click', () => { ov.remove(); startQuiz(pool, saveResult, count); });
      const done = el('button', 'dk-btn ghost', '닫기');
      done.addEventListener('click', closeQuiz);
      box.appendChild(fresh); box.appendChild(done);
      ov.appendChild(box);
    }
    render();
  }

  // ================= ✍️ 받아쓰기 (엄마가 불러 주고 아이가 쓰는 10단어) =================
  // 1·2·3단계로 나눈 전체 단어(약 1,000개)를 10단어씩 묶어서 보여 줍니다.
  //  · 엄마 불러주기: 단어·뜻이 보이고, 줄을 터치하면 DK 원어민 발음이 나옵니다.
  //  · 직접 쓰기: 단어가 가려지고 입력칸이 나오며, [채점하기]로 한꺼번에 O/X를 봅니다.
  //  · 오늘 한 10단어는 localStorage에 남겨서, 다음에 들어오면 안 한 단어부터 10개가 나옵니다.
  //  · 한 단계의 남은 단어가 10개보다 적으면 다음 단계 단어로 채워서 언제나 10단어로 합니다.
  const DICT_KEY = 'dk_dict_' + (studentId || 'guest');
  const DICT_LEVELS = [
    { n: 1, name: '1단계', desc: '들리는 대로 쓰면 되는 기본 단어' },
    { n: 2, name: '2단계', desc: '매직 e·이중모음·r모음처럼 규칙이 하나 더 있는 단어' },
    { n: 3, name: '3단계', desc: '긴 단어·복합어·불규칙 철자' },
  ];
  const DICT_N = 10;                 // 하루에 하는 단어 수 (기본값, 5단어씩 고를 수도 있음)
  let dictData = null;               // { '1': [[코드, 한글 뜻], ...], ... }
  let dictState = null;              // localStorage에 저장하는 진행 기록

  const dictBtn = document.getElementById('dict-btn');

  function dictLoad() {
    if (dictState) return dictState;
    let s = null;
    try { s = JSON.parse(storeGet(DICT_KEY) || 'null'); } catch (e) {}
    dictState = (s && typeof s === 'object') ? s : {};
    if (!dictState.levels || typeof dictState.levels !== 'object') dictState.levels = {};
    if (!Array.isArray(dictState.cur)) dictState.cur = [];
    if (typeof dictState.curLv !== 'number') dictState.curLv = 0;
    if (dictState.mode !== 'type') dictState.mode = 'mom';
    if (typeof dictState.hide !== 'boolean') dictState.hide = false;
    if (dictState.per !== 5) dictState.per = DICT_N;
    return dictState;
  }
  function dictSave() { try { storeSet(DICT_KEY, JSON.stringify(dictLoad())); } catch (e) {} }
  function dictPer() { return dictLoad().per === 5 ? 5 : DICT_N; }   // 5단어씩 / 10단어씩
  function dictLvState(lv) {
    const st = dictLoad();
    const key = String(lv);
    let L = st.levels[key];
    if (!L || typeof L !== 'object') L = st.levels[key] = {};
    if (!Array.isArray(L.done)) L.done = [];
    return L;
  }
  function dictDoneSet(lv) { return new Set(dictLvState(lv).done); }
  // 아직 하지 않은 단어 (자기 단계 표시를 달아서)
  function dictUndone(lv) {
    const list = (dictData && dictData[String(lv)]) || [];
    const done = dictDoneSet(lv);
    const out = [];
    list.forEach(function (x) {
      if (!done.has(x[0])) out.push({ code: x[0], word: nameOf(x[0]), ko: x[1], lv: lv });
    });
    return out;
  }
  // 단계별 남은 단어 수 (다음 단계 채우기 포함)
  function dictRemain(lv) {
    let n = 0;
    for (let l = lv; l <= DICT_LEVELS.length; l++) n += dictUndone(l).length;
    return n;
  }

  // 단어 목록 파일은 처음 받아쓰기를 열 때 한 번만 받아 옵니다.
  function dictFetch() {
    if (dictData) return Promise.resolve(dictData);
    return fetch('dictation.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (d) { dictData = d; return d; });
  }

  // ---------- 받아쓰기 기록을 서버에도 저장 (kv 컬렉션의 dkprog_학생ID 문서) ----------
  //  · 이 기기의 localStorage(dk_dict_학생ID)와 함께, 단계별로 끝낸 단어 코드 목록을 서버에 남깁니다.
  //    그래서 다른 기기에서 같은 링크로 들어와도 하던 곳부터 이어서 할 수 있습니다.
  //  · 채점 점수와 완료 기록은 dictHistory 에 쌓고, 관리자 화면(admin.html)의 주간 현황이 읽습니다.
  //  · 미리보기(?preview=1)에서는 서버에 아무것도 쓰지 않습니다.
  function clockStr() {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  // 기록 배열은 오래된 것부터 덜어냅니다 (35일치 · 최대 600개). 날짜는 'YYYY-MM-DD' 라 문자열 비교로 정렬됩니다.
  function histPrune(list) {
    const d = new Date(); d.setDate(d.getDate() - 34);
    const cutoff = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return (Array.isArray(list) ? list : [])
      .filter(function (e) { return e && typeof e === 'object' && String(e.day || '') >= cutoff; })
      .slice(0, 600);
  }
  function dictTotalsMap() {
    const m = {};
    DICT_LEVELS.forEach(function (LV) {
      const list = (dictData && dictData[String(LV.n)]) || null;
      if (list) m[String(LV.n)] = list.length;
    });
    return m;
  }
  function dictCanSync() { return !!progDocId && typeof db !== 'undefined'; }

  // 서버 기록에 합치기: opt = { addDone:{lv:[코드]}, resetLv:[lv], words:완료단어수, record:{...} }
  //  읽고-고쳐-쓰기를 한 트랜잭션으로 해서, 두 기기에서 동시에 해도 목록이 사라지지 않습니다.
  async function dictSync(opt) {
    if (memOnly() || !dictCanSync()) return false;
    opt = opt || {};
    const ref = db.collection('kv').doc(progDocId);
    const day = todayStr();
    try {
      await db.runTransaction(async function (tx) {
        const snap = await tx.get(ref);
        const d = (snap && snap.exists) ? (snap.data() || {}) : {};
        const done = {};
        DICT_LEVELS.forEach(function (LV) {
          const k = String(LV.n);
          done[k] = (d.dictLevelDone && Array.isArray(d.dictLevelDone[k])) ? d.dictLevelDone[k].slice(0, 1200) : [];
        });
        if (opt.addDone) {
          Object.keys(opt.addDone).forEach(function (k) {
            if (!done[k]) done[k] = [];
            const set = new Set(done[k]);
            (opt.addDone[k] || []).forEach(function (c) { set.add(c); });
            done[k] = Array.from(set);
          });
        }
        if (opt.resetLv) opt.resetLv.forEach(function (n) { done[String(n)] = []; });
        const data = {
          name: studentName,
          total: words.length,
          updatedAt: FV.serverTimestamp(),   // 관리자 '최근 학습순' 정렬 기준 (받아쓰기도 학습으로 칩니다)
          dictLevelDone: done,
          dictDone: DICT_LEVELS.reduce(function (n, LV) { return n + done[String(LV.n)].length; }, 0),
          dictAt: FV.serverTimestamp(),
        };
        const totals = dictTotalsMap();
        if (Object.keys(totals).length) data.dictTotals = totals;
        if (opt.record) {
          const hist = Array.isArray(d.dictHistory) ? d.dictHistory.slice() : [];
          hist.unshift(opt.record);
          data.dictHistory = histPrune(hist);
          data.dictLast = opt.record;
          data.dictDay = day;
          data.dictDayWords = (d.dictDay === day ? (Number(d.dictDayWords) || 0) : 0) + (Number(opt.words) || 0);
        }
        if (opt.resetLv) {
          const ra = (d.dictResetAt && typeof d.dictResetAt === 'object') ? Object.assign({}, d.dictResetAt) : {};
          opt.resetLv.forEach(function (n) { ra[String(n)] = Date.now(); });
          data.dictResetAt = ra;
        }
        tx.set(ref, data, { merge: true });
      });
      return true;
    } catch (e) {
      return false;   // 이 기기 localStorage에는 이미 남아 있으므로, 다음 기록 때 다시 합쳐집니다
    }
  }

  // 서버 기록 받아오기: 다른 기기에서 끝낸 단어를 이 기기 목록에 합칩니다.
  //  (이 기기에만 있는 단어는 서버로 올려 두 기기를 같은 상태로 맞춥니다. 미리보기는 읽기만.)
  async function dictPull() {
    if (SHARED || !dictCanSync()) return false;         // 공용 계정: 다른 기기 기록을 받아오지 않음
    let d = null;
    try {
      const snap = await db.collection('kv').doc(progDocId).get();
      if (!snap || !snap.exists) return false;
      d = snap.data() || {};
    } catch (e) { return false; }
    const remoteDone = (d.dictLevelDone && typeof d.dictLevelDone === 'object') ? d.dictLevelDone : {};
    const remoteReset = (d.dictResetAt && typeof d.dictResetAt === 'object') ? d.dictResetAt : {};
    const st = dictLoad();
    if (!st.resetAt || typeof st.resetAt !== 'object') st.resetAt = {};
    let changed = false;
    const push = {}, resetPush = [];
    DICT_LEVELS.forEach(function (LV) {
      const k = String(LV.n);
      const rs = Array.isArray(remoteDone[k]) ? remoteDone[k] : [];
      const rr = Number(remoteReset[k]) || 0;
      const lr = Number(st.resetAt[k]) || 0;
      const L = dictLvState(LV.n);
      if (rr > lr) {                       // 다른 기기에서 이 단계를 초기화함 → 서버 목록으로 맞춤
        if (L.done.length !== rs.length || L.done.some(function (c) { return rs.indexOf(c) < 0; })) {
          L.done = rs.slice(); changed = true;
        }
        st.resetAt[k] = rr;
        return;
      }
      if (lr > rr) resetPush.push(LV.n);   // 이 기기의 초기화가 더 최근 → 서버에도 반영
      const set = new Set(L.done);
      const before = set.size;
      rs.forEach(function (c) { set.add(c); });
      if (set.size !== before) { L.done = Array.from(set); changed = true; }
      const rset = new Set(rs);
      const missing = L.done.filter(function (c) { return !rset.has(c); });
      if (missing.length) push[k] = missing;
    });
    if (changed) dictSave();
    if (!memOnly() && (resetPush.length || Object.keys(push).length)) {
      dictSync({ addDone: push, resetLv: resetPush.length ? resetPush : null });
    }
    return changed;
  }

  // 학습 완료·퀴즈 같은 다른 이력도 같은 학생 문서에 날짜별로 쌓습니다 (관리자 주간 현황용).
  //  field: 'learnHistory' | 'quizHistory', entry: {day, t, ...}
  async function progAppend(field, entry) {
    if (memOnly() || !dictCanSync() || !entry) return false;
    const ref = db.collection('kv').doc(progDocId);
    try {
      await db.runTransaction(async function (tx) {
        const snap = await tx.get(ref);
        const d = (snap && snap.exists) ? (snap.data() || {}) : {};
        const list = Array.isArray(d[field]) ? d[field].slice() : [];
        list.unshift(entry);
        const data = { name: studentName, total: words.length, updatedAt: FV.serverTimestamp() };
        data[field] = histPrune(list);
        tx.set(ref, data, { merge: true });
      });
      return true;
    } catch (e) { return false; }
  }

  function dictRecord(kind, n, right, wrong, mode, lvNum) {
    const score = (typeof right === 'number') ? right : null;
    return {
      day: todayStr(), t: clockStr(), kind: kind, lv: lvNum, mode: mode,
      n: n, right: score, score: score, wrong: (wrong || []).slice(0, 20),
    };
  }

  // ---------- 소리 ----------
  // DK 카드의 파란 단어를 눌렀을 때 나오는 것과 같은 녹음 파일(assets/audio/코드_w.mp3)을 씁니다.
  // 그 파일을 못 받았을 때만 TTS로 대신 읽어 줍니다.
  let dictAudio = null;
  let dictToken = 0;
  let dictPlaying = null;        // 지금 재생 중인 단어 코드
  let dictPaint = function () {};
  function dictStop() {
    dictToken++;
    dictPlaying = null;
    if (dictAudio) { try { dictAudio.pause(); } catch (e) {} }
    try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) {}
  }
  function dictTts(text, done) {
    let fired = false;
    const fin = function () { if (fired) return; fired = true; if (done) done(); };
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') { setTimeout(fin, 800); return; }
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US'; u.rate = 0.85;
      const vs = speechSynthesis.getVoices ? speechSynthesis.getVoices() : [];
      const v = vs.find(function (x) { return /^en[-_]US/i.test(x.lang); }) || vs.find(function (x) { return /^en/i.test(x.lang); });
      if (v) u.voice = v;
      u.onend = fin; u.onerror = fin;
      setTimeout(fin, 4000);
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch (e) { setTimeout(fin, 800); }
  }
  function dictPlay(entry, after) {
    const my = ++dictToken;
    if (!dictAudio) dictAudio = new Audio();
    dictPlaying = entry.code;
    dictPaint();
    let usedTts = false;
    const done = function () { if (my !== dictToken) return; dictPlaying = null; dictPaint(); if (after) after(); };
    const tts = function () { if (usedTts) return; usedTts = true; dictTts(entry.word, done); };
    try { dictAudio.pause(); } catch (e) {}
    dictAudio.onended = done;
    dictAudio.onerror = tts;
    dictAudio.src = 'assets/audio/' + entry.code + '_w.mp3';
    try { dictAudio.currentTime = 0; } catch (e) {}
    const p = dictAudio.play();
    if (p && p.catch) p.catch(function () { if (my === dictToken) tts(); });
  }

  // ---------- 화면 ----------
  function openDictation() {
    dictLoad();
    const ov = makeOverlay();
    const box = el('div', 'dict-box');
    ov.appendChild(box);

    let data = null;        // { '1': [[코드, 뜻], ...], ... }
    let lv = 0;             // 지금 고른 단계
    let setRows = [];       // 오늘의 10단어 (단계가 섞일 수 있음: {code, word, ko, lv})
    let rows = [];          // 지금 화면에 보이는 줄 (틀린 것만 다시 쓸 때 줄어듦)
    let inputs = [];        // 직접 쓰기 입력칸
    let pinValues = {};     // 채점해도 쓴 답이 남아 있게
    let graded = null;      // [true/false, ...] 채점 전에는 null
    let resetArm = 0;       // 두 번 눌러야 초기화/다시 시작
    let onLevels = true;    // 지금 단계 고르기 화면인지 (서버 기록을 늦게 받았을 때 다시 그릴지 판단)

    function close() { dictStop(); ov.remove(); }
    function lvName(n) { return (DICT_LEVELS.filter(function (x) { return x.n === n; })[0] || {}).name || ''; }

    function head(titleText, backFn) {
      const h = el('div', 'dict-head');
      if (backFn) {
        const b = el('button', 'dk-mini', '← 단계');
        b.addEventListener('click', function () { dictStop(); backFn(); });
        h.appendChild(b);
      }
      h.appendChild(el('span', 'ttl', titleText));
      const x = el('button', 'dk-x dict-x', '✕');
      x.addEventListener('click', close);
      h.appendChild(x);
      return h;
    }
    function dictReset(n) {
      const L = dictLvState(n); L.done = [];
      const st = dictLoad(); st.cur = []; st.curLv = 0;
      if (!st.resetAt || typeof st.resetAt !== 'object') st.resetAt = {};
      st.resetAt[String(n)] = Date.now();       // 다른 기기에도 전해질 초기화 시각
      resetArm = 0; dictSave();
      dictSync({ resetLv: [n] });
    }

    // ----- 1) 단계 고르기 -----
    function renderLevels() {
      dictStop();
      lv = 0;
      onLevels = true;
      box.innerHTML = '';
      box.appendChild(head('✍️ 받아쓰기'));
      box.appendChild(el('p', 'dk-sub', '단계를 고르면 오늘의 ' + dictPer() + '단어가 한 번에 나와요.\n엄마가 불러 주고 아이가 받아쓰면 됩니다.'));

      const perWrap = el('div', 'dict-per');
      perWrap.appendChild(el('span', 'dict-per-t', '하루에 몇 단어씩?'));
      const perBtns = el('div', 'dict-modes');
      const p5 = el('button', 'mode-btn' + (dictPer() === 5 ? ' on' : ''), '5단어씩');
      const p10 = el('button', 'mode-btn' + (dictPer() === 10 ? ' on' : ''), '10단어씩');
      function setPer(n) {
        const st = dictLoad();
        if (st.per === n) return;
        st.per = n; st.cur = []; st.curLv = 0;
        dictSave();
        renderLevels();
      }
      p5.addEventListener('click', function () { setPer(5); });
      p10.addEventListener('click', function () { setPer(10); });
      perBtns.appendChild(p5); perBtns.appendChild(p10);
      perWrap.appendChild(perBtns);
      box.appendChild(perWrap);

      if (!data) {
        box.appendChild(el('p', 'dk-sub', '단어 목록을 불러오는 중...'));
        return;
      }
      DICT_LEVELS.forEach(function (LV) {
        const list = data[String(LV.n)] || [];
        const L = dictLvState(LV.n);
        const codeSet = new Set(list.map(function (x) { return x[0]; }));
        L.done = L.done.filter(function (c) { return codeSet.has(c); });   // 목록에서 사라진 단어 정리
        const done = L.done.length, total = list.length;
        const finished = total > 0 && done >= total;

        const card = el('div', 'lv-card' + (finished ? ' done' : ''));
        card.setAttribute('role', 'button');
        const top = el('div', 'lv-top');
        top.appendChild(el('b', 'lv-name', LV.name));
        if (finished) top.appendChild(el('span', 'lv-badge', '모두 완료'));
        top.appendChild(el('span', 'lv-go', (finished ? '다시 풀기' : (done ? '이어서 ' + dictPer() + '단어' : dictPer() + '단어 시작')) + ' ▶'));
        card.appendChild(top);
        card.appendChild(el('div', 'lv-desc', LV.desc));
        const prow = el('div', 'lv-progrow');
        prow.appendChild(el('span', 'lv-prog', done + ' / ' + total + ' 완료'));
        card.appendChild(prow);
        const bar = el('div', 'dk-bar lv-bar');
        const fill = el('i');
        bar.appendChild(fill);
        fill.style.width = (total ? Math.round(done / total * 100) : 0) + '%';
        card.appendChild(bar);

        // 카드 아무 곳이나 눌러도 시작 (모두 끝났으면 두 번 눌러야 처음부터)
        card.addEventListener('click', function () {
          if (!finished) { lv = LV.n; renderSet(); return; }
          if (resetArm !== LV.n) {
            resetArm = LV.n;
            const go = card.querySelector('.lv-go');
            go.textContent = '정말 처음부터?';
            setTimeout(function () { if (resetArm === LV.n) { resetArm = 0; go.textContent = '다시 풀기 ▶'; } }, 3000);
            return;
          }
          dictReset(LV.n);
          renderLevels();
        });
        if (done) {
          const rs = el('button', 'lv-reset', '🔄 초기화');
          let arm = false;
          rs.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (!arm) {
              arm = true;
              rs.textContent = '정말 초기화?';
              setTimeout(function () { if (!arm) return; arm = false; rs.textContent = '🔄 초기화'; }, 3000);
              return;
            }
            dictReset(LV.n);
            renderLevels();
          });
          prow.appendChild(rs);
        }
        box.appendChild(card);
      });
    }

    // ----- 2) 오늘의 10단어 (모자라면 다음 단계에서 채움) -----
    function buildBatch(n, otherRandom) {
      const st = dictLoad();
      // 지난번에 보던 세트가 남아 있고 아직 하나도 안 했으면 그대로 다시 보여 줌
      if (!otherRandom && st.cur.length && st.curLv === n) {
        const ok = st.cur.every(function (it) {
          const list = data[String(it.lv)] || [];
          const has = list.some(function (x) { return x[0] === it.code; });
          return has && !dictDoneSet(it.lv).has(it.code);
        });
        if (ok) {
          const map = {};
          st.cur.forEach(function (it) { map[it.code] = it; });
          const out = st.cur.map(function (it) {
            const list = data[String(it.lv)] || [];
            const item = list.filter(function (x) { return x[0] === it.code; })[0];
            return { code: it.code, word: nameOf(it.code), ko: item ? item[1] : '', lv: it.lv };
          }).filter(function (e) { return e.ko !== undefined; });
          if (out.length) return out;
        }
      }
      const per = dictPer();
      const skip = new Set(otherRandom ? st.cur.map(function (it) { return it.code; }) : []);
      const out = [];
      for (let l = n; l <= DICT_LEVELS.length && out.length < per; l++) {
        let pool = dictUndone(l).filter(function (e) { return !skip.has(e.code); });
        if (otherRandom) pool = shuffle(pool);
        for (let i = 0; i < pool.length && out.length < per; i++) out.push(pool[i]);
      }
      st.cur = out.map(function (e) { return { code: e.code, lv: e.lv }; });
      st.curLv = n;
      dictSave();
      return out;
    }

    function renderSet() {
      dictStop();
      onLevels = false;
      setRows = buildBatch(lv);
      rows = setRows;
      inputs = []; pinValues = {}; graded = null;
      paintSet();
    }

    function paintSet() {
      const list = data[String(lv)] || [];
      const L = dictLvState(lv);
      const codeSet = new Set(list.map(function (x) { return x[0]; }));
      const done = L.done.filter(function (c) { return codeSet.has(c); }).length;
      const st = dictLoad();
      const mode = st.mode, hide = st.hide;
      const mixedLv = {};
      setRows.forEach(function (e) { if (e.lv !== lv) mixedLv[e.lv] = (mixedLv[e.lv] || 0) + 1; });

      box.innerHTML = '';
      box.appendChild(head(lvName(lv) + ' · 오늘의 ' + setRows.length + '단어', renderLevels));
      let prog = lvName(lv) + '  ' + done + ' / ' + list.length + ' 완료';
      Object.keys(mixedLv).forEach(function (k) { prog += '  ·  ' + lvName(Number(k)) + ' ' + mixedLv[k] + '단어 포함'; });
      box.appendChild(el('div', 'dict-prog', prog));

      const modes = el('div', 'dict-modes');
      const m1 = el('button', 'mode-btn' + (mode === 'mom' ? ' on' : ''), '👩 엄마 불러주기');
      m1.addEventListener('click', function () { st.mode = 'mom'; dictSave(); dictStop(); paintSet(); });
      const m2 = el('button', 'mode-btn' + (mode === 'type' ? ' on' : ''), '⌨️ 직접 쓰기');
      m2.addEventListener('click', function () { st.mode = 'type'; dictSave(); dictStop(); paintSet(); });
      modes.appendChild(m1); modes.appendChild(m2);
      box.appendChild(modes);

      const tools = el('div', 'dict-tools');
      const hb = el('button', 'dk-mini', mode === 'type' ? (hide ? '👁 뜻 보기' : '🙈 뜻 가리기') : (hide ? '👁 보기' : '🙈 가리기'));
      hb.addEventListener('click', function () { const s2 = dictLoad(); s2.hide = !s2.hide; dictSave(); paintSet(); });
      tools.appendChild(hb);

      const allBtn = el('button', 'dk-mini', '▶ 전체 듣기');
      let allRunning = false;
      allBtn.addEventListener('click', function () {
        if (allRunning) { allRunning = false; dictStop(); allBtn.textContent = '▶ 전체 듣기'; return; }
        allRunning = true;
        allBtn.textContent = '■ 멈춤';
        let i = 0;
        const nextOne = function () {
          if (!allRunning || i >= rows.length) { allRunning = false; allBtn.textContent = '▶ 전체 듣기'; return; }
          const e = rows[i++];
          dictPlay(e, function () { setTimeout(nextOne, 700); });
        };
        nextOne();
      });
      tools.appendChild(allBtn);

      const otherBtn = el('button', 'dk-mini', '🔄 다른 ' + setRows.length + '개');
      otherBtn.addEventListener('click', function () {
        dictStop();
        setRows = buildBatch(lv, true);
        rows = setRows;
        inputs = []; pinValues = {}; graded = null;
        paintSet();
      });
      tools.appendChild(otherBtn);
      box.appendChild(tools);

      // 10단어 줄
      const wrap = el('div', 'dict-rows');
      dictPaint = function () {
        const all = box.querySelectorAll('.dict-rows .d-row');
        for (let i = 0; i < all.length; i++) {
          all[i].classList.toggle('playing', !!dictPlaying && all[i].getAttribute('data-code') === dictPlaying);
        }
      };
      rows.forEach(function (e, i) {
        const row = el('div', 'd-row');
        row.setAttribute('data-code', e.code);
        if (graded && graded[i] === true) row.classList.add('ok');
        if (graded && graded[i] === false) row.classList.add('no');
        row.appendChild(el('div', 'no', String(i + 1)));

        const mid = el('div', 'mid');
        if (mode === 'mom') {
          const wline = el('div', 'wline');
          wline.appendChild(el('span', 'w', hide ? '•••' : e.word));
          if (!hide) wline.appendChild(el('span', 'k', e.ko));
          if (e.lv !== lv) wline.appendChild(el('span', 'lvtag', lvName(e.lv)));
          mid.appendChild(wline);
          row.addEventListener('click', function () { dictStop(); dictPaint(); dictPlay(e); });
        } else {
          const inp = document.createElement('input');
          inp.type = 'text';
          inp.className = 'd-inp';
          inp.setAttribute('autocomplete', 'off');
          inp.setAttribute('autocapitalize', 'off');
          inp.setAttribute('autocorrect', 'off');
          inp.setAttribute('spellcheck', 'false');
          inp.setAttribute('inputmode', 'text');
          inp.setAttribute('enterkeyhint', 'done');
          inp.setAttribute('placeholder', '듣고 써 보세요');
          inp.value = pinValues[i] || '';
          inp.addEventListener('input', function () { pinValues[i] = inp.value; });
          inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); } });
          inputs.push(inp);
          mid.appendChild(inp);
          const hint = el('div', 'k', (hide ? '' : e.ko) + (e.lv !== lv ? (hide ? lvName(e.lv) : ' · ' + lvName(e.lv)) : ''));
          mid.appendChild(hint);
          if (graded && graded[i] === false) mid.appendChild(el('div', 'ans', '정답: ' + e.word));
        }
        row.appendChild(mid);

        const sp = el('button', 'spk', '🔊');
        sp.setAttribute('aria-label', e.word + ' 듣기');
        sp.addEventListener('click', function (ev) { ev.stopPropagation(); dictStop(); dictPaint(); dictPlay(e); });
        row.appendChild(sp);

        if (mode === 'type' && graded) row.appendChild(el('div', 'mark', graded[i] ? '⭕' : '❌'));
        wrap.appendChild(row);
      });
      box.appendChild(wrap);

      // 점수 / 채점 / 완료
      const foot = el('div', 'dict-foot');
      if (mode === 'type') {
        if (graded) {
          const right = graded.filter(Boolean).length;
          foot.appendChild(el('div', 'dict-score', '⭕ ' + right + ' / ' + rows.length + '점'));
          if (right < rows.length) {
            const again = el('button', 'dk-btn ghost', '🔁 틀린 단어 다시 듣기');
            again.addEventListener('click', function () {
              const wrongRows = rows.filter(function (e, i) { return graded[i] === false; });
              let i = 0;
              const nextOne = function () { if (i >= wrongRows.length) return; const e = wrongRows[i++]; dictPlay(e, function () { setTimeout(nextOne, 700); }); };
              nextOne();
            });
            foot.appendChild(again);
            const redo = el('button', 'dk-btn ghost', '✏️ 틀린 단어만 다시 쓰기');
            redo.addEventListener('click', function () {
              rows = rows.filter(function (e, i) { return graded[i] === false; });
              inputs = []; pinValues = {}; graded = null;
              paintSet();
            });
            foot.appendChild(redo);
          }
        } else {
          const gb = el('button', 'dk-btn', '📝 채점하기');
          gb.addEventListener('click', function () {
            graded = rows.map(function (e, i) {
              const v = (inputs[i] && inputs[i].value) || '';
              return norm(v) !== '' && norm(v) === norm(e.word);
            });
            // 채점 결과(점수·틀린 단어)를 서버 기록에 남겨 관리자 화면에서 볼 수 있게 합니다
            const right = graded.filter(Boolean).length;
            const wrongCodes = rows.filter(function (e, i) { return graded[i] === false; }).map(function (e) { return e.code; });
            dictSync({ record: dictRecord('check', rows.length, right, wrongCodes, 'type', lv) });
            paintSet();
          });
          foot.appendChild(gb);
        }
      }
      const doneBtn = el('button', 'dk-btn', '✅ 오늘 ' + setRows.length + '단어 완료 (다음 ' + dictPer() + '단어 준비)');
      doneBtn.addEventListener('click', function () {
        // 단어마다 자기 단계에 완료로 기록 (1단계에서 나왔지만 2단계 단어면 2단계에)
        setRows.forEach(function (e) {
          const L2 = dictLvState(e.lv);
          const s = new Set(L2.done);
          s.add(e.code);
          L2.done = Array.from(s);
        });
        const s3 = dictLoad(); s3.cur = []; s3.curLv = 0;
        dictSave();
        // 끝낸 단어와 오늘 완료 수, 최근 기록을 서버에도 저장 (다른 기기에서 이어서)
        const add = {};
        setRows.forEach(function (e) {
          const k = String(e.lv);
          if (!add[k]) add[k] = [];
          add[k].push(e.code);
        });
        const right = graded ? graded.filter(Boolean).length : null;
        dictSync({
          addDone: add,
          words: setRows.length,
          record: dictRecord('done', setRows.length, right, [], st.mode === 'type' ? 'type' : 'mom', lv),
        });
        dictStop();
        renderDone();
      });
      foot.appendChild(doneBtn);
      box.appendChild(foot);
      dictPaint();
    }

    // ----- 3) 완료 안내 -----
    function renderDone() {
      onLevels = false;
      const list = data[String(lv)] || [];
      const L = dictLvState(lv);
      const codeSet = new Set(list.map(function (x) { return x[0]; }));
      const done = L.done.filter(function (c) { return codeSet.has(c); }).length;
      const allDone = done >= list.length;
      const byLv = {};
      setRows.forEach(function (e) { byLv[e.lv] = (byLv[e.lv] || 0) + 1; });
      box.innerHTML = '';
      box.appendChild(head('✍️ 받아쓰기'));
      box.appendChild(el('div', 'dk-emoji', '🎉'));
      box.appendChild(el('p', 'dk-title', setRows.length + '단어 완료! 수고했어요'));
      box.appendChild(el('p', 'dk-sub', lvName(lv) + '  ' + done + ' / ' + list.length + ' 완료'));
      const others = Object.keys(byLv).filter(function (k) { return Number(k) !== lv; });
      if (others.length) {
        const t = others.map(function (k) { return lvName(Number(k)) + ' ' + byLv[k] + '단어'; }).join(', ');
        box.appendChild(el('p', 'dk-sub', t + '도 함께 완료했어요.'));
      }
      if (allDone) {
        box.appendChild(el('p', 'dk-sub', '이 단계 단어를 모두 했어요!'));
        const again = el('button', 'dk-btn', '🔄 처음부터 다시 풀기');
        again.addEventListener('click', function () { dictReset(lv); renderSet(); });
        box.appendChild(again);
      }
      const next = el('button', 'dk-btn', '▶ 다음 ' + dictPer() + '단어');
      next.addEventListener('click', function () {
        if (allDone && dictRemain(lv) <= 0) { renderLevels(); return; }
        renderSet();
      });
      box.appendChild(next);
      const back = el('button', 'dk-btn ghost', '단계 선택으로');
      back.addEventListener('click', renderLevels);
      box.appendChild(back);
    }

    renderLevels();
    dictFetch().then(function (d) { data = d; renderLevels(); })
      .catch(function () {
        box.innerHTML = '';
        box.appendChild(head('✍️ 받아쓰기'));
        box.appendChild(el('p', 'dk-sub', '단어 목록을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 열어 주세요.'));
      });
    // 서버에 쌓인 받아쓰기 기록을 받아와 이 기기 목록과 합칩니다 (다른 기기에서 이어서 하기).
    // 늦게 도착해 이미 단어 세트를 열었다면 화면을 되돌리지 않습니다.
    dictPull().then(function (changed) { if (changed && onLevels) renderLevels(); });
  }
  if (dictBtn) dictBtn.addEventListener('click', openDictation);

  askCycleIfNeeded().then(askGoalIfNeeded);

})();
