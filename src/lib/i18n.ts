export type Language = "ru" | "tk";

export const LANGUAGE_KEY = "blockblast_language";

const ru: Record<string, string> = {
  "Hasap": "Счёт", "Rekord": "Рекорд", "Soňky ädimi yzyna al": "Отменить ход",
  "Sež": "Пауза", "Sesi öçürmek": "Выключить звук", "Ses açmak": "Включить звук",
  "Pauza": "Пауза", "Комбо": "Комбо", "bloklary yar, yeniji bol, bayrak gazan": "Ломай блоки, побеждай и получай награды",
  "Salam, {name}!": "Привет, {name}!", "Dowam et": "Продолжить", "Täze oýun": "Новая игра",
  "Oýnamak": "Играть", "Reýting": "Рейтинг", "Profil": "Профиль", "Temalar dükany": "Магазин тем",
  "Çykmak": "Выйти", "Düşürmek": "Установить приложение", "Dükän": "Магазин", "Temalar": "Темы",
  "Meýdanyň we bloklaryň keşbini saýla.": "Выбери оформление поля и блоков.", "Taýýar": "Готово",
  "Oýun gutardy": "Игра окончена", "Gaýtadan oýnamak": "Играть снова", "Netijäni paýlaşmak": "Поделиться результатом",
  "Menýu": "Меню", "Oýunçy profili": "Профиль игрока", "Gapjyk": "Кошелёк", "Gapjykdaky balans": "Баланс кошелька",
  "Wallet +{reward} m": "В кошелёк начислено +{reward} m",
  "Rewards: 1,000 → 1 m · 2,000 → 2 m · 3,000 → 3 m": "Награды: 1 000 → 1 m · 2 000 → 2 m · 3 000 → 3 m",
  "Synag netijesi: {score}": "Результат испытания: {score}",
  "Soňky ädimi yzyna al (reklama bilen)": "Отменить ход за рекламу",
  "Reklama görüp dowam et": "Продолжить за рекламу",
  "Gapjyga baýrak goşulmady. Interneti barlap, soňrak gaýtadan synanyşyň.": "Награду не удалось зачислить в кошелёк. Проверьте интернет и попробуйте позже.",
  "Baýragy gaýtadan synap gör": "Повторить начисление",
  "Withdrawal amount": "Сумма вывода",
  "Your game name and phone number will be visible to the admin in the game.": "Имя игрока и номер телефона из профиля будут видны администратору в игре.",
  "Request withdrawal": "Запросить вывод",
  "Sending withdrawal request...": "Отправляем запрос…",
  "Pending withdrawal: {amount} m": "Запрос на вывод {amount} m рассматривается.",
  "Funds are reserved while the request is reviewed.": "Средства зарезервированы на время рассмотрения запроса.",
  "Withdrawal request sent.": "Заявка сохранена, администратор увидит её в игре. Сумма зарезервирована.",
  "Withdrawal requests": "Заявки на вывод",
  "No pending withdrawal requests.": "Нет ожидающих заявок на вывод.",
  "Accept": "Принять", "Reject": "Отклонить", "Processing...": "Обрабатываем…",
  "Could not process withdrawal request.": "Не удалось обработать заявку.",
  "Could not submit the request. Check the amount and try again.": "Не удалось отправить запрос. Проверьте сумму и попробуйте снова.",
  "Ad is loading...": "Загружается реклама…",
  "Please wait while the ad loads": "Подождите, загружается реклама…",
  "Ad unavailable. Watch the ad to start the game.": "Реклама недоступна. Посмотрите рекламу, чтобы начать игру.",
  "Soňky ýumuş": "Задание дня", "Oýunlar": "Игры", "Setirler": "Линии", "Kombo": "Комбо",
  "Siziň referral linkiňiz": "Ваша реферальная ссылка", "Göçürildi": "Скопировано", "Linki göçür": "Скопировать ссылку",
  "Invited players": "Приглашённые игроки", "Loading referrals...": "Загружаем приглашённых…",
  "No referrals yet.": "Пока никто не зарегистрировался по вашей ссылке.",
  "Ads watched: {count}/50": "Просмотры рекламы: {count}/50",
  "Reward paid: 2 m": "Бонус 2 м начислен",
  "Reward pending: {remaining} ads left": "До бонуса осталось просмотров рекламы: {remaining}",
  "24 sagat galýar": "До конца дня", "Ýüklenýär...": "Загрузка...", "Has ýazgy ýok": "Пока нет результатов",
  "Orta": "Средний", "Kyn": "Сложный", "Ekstrim": "Экстрим", "Günlük synag": "Испытание дня",
  "Şu günki iň gowy netije": "Лучший результат сегодня", "Her gün hemmeler üçin şol bir meýdan we figuralar.": "Каждый день для всех одинаковые поле и фигуры.",
  "Synagy başla": "Начать испытание", "Synagyň netijesi": "Результат испытания", "Şu günki rekord": "Рекорд дня",
  "Synagy gaýtala": "Повторить испытание", "Dil": "Язык", "Ýagty we tanyş": "Яркая и привычная", "Ýyly reňkler": "Тёплые цвета",
  "Sowuk tolkunlar": "Холодные волны", "Gijeki şöhle": "Ночное сияние", "Klassik": "Классика", "Gün ýaşmagy": "Закат",
  "Okean": "Океан", "Neon": "Неон", "Registrasiýa": "Регистрация", "Girmek": "Войти", "Ady": "Имя",
  "Save name": "Изменить имя", "Saving name...": "Сохраняем имя…", "Name saved": "Имя сохранено",
  "Daily leaderboard": "Рейтинг дня", "All-time top": "Топ за всё время", "No all-time records": "Пока нет рекордов",
  "Daily leaderboard reward": "Награда за рейтинг дня", "You received {reward} m": "Вам начислено {reward} m",
  "Reward notifications": "Уведомления о наградах", "No reward notifications.": "Начислений пока нет.",
  "Daily task draw reward": "Награда за розыгрыш заданий", "Wallet credit": "Начисление в кошелёк",
  "Ad view notifications": "Уведомления о просмотрах рекламы", "No ad view notifications.": "Просмотров рекламы пока нет.",
  "Ad views: {count}": "Просмотров: {count}",
  "Add leaderboard points": "Добавить очки в рейтинг", "Added points appear in today's rating and the all-time top.": "Начисленные очки появятся в рейтинге дня и топе за всё время.",
  "Player": "Участник", "No players found": "Участники не найдены", "Today": "Сегодня", "All-time": "За всё время",
  "Points to add": "Сколько очков добавить", "Add points": "Добавить очки", "Adding...": "Начисляем…",
  "Points added: {points} · Today: {daily} · All-time: {allTime}": "Добавлено: {points} · Сегодня: {daily} · За всё время: {allTime}",
  "Could not add points.": "Не удалось добавить очки.",
  "Daily tasks": "Задания на сегодня", "Play 10 games": "Сыграть 10 игр", "Score 2222 points": "Набрать 2222 очка",
  "Score 3333 points": "Набрать 3333 очка", "Make 5 double combos": "Сделать 5 комбо 2×", "Make 3 triple combos": "Сделать 3 комбо 3×",
  "Daily task draw info": "За каждое задание — 1 билет. За все 5 — ещё 1 билет. Розыгрыш: до 3 победителей по 5 м.",
  "Completed": "Выполнено", "Reward: {reward} m": "Награда: {reward} м", "Progress: {progress}/{target}": "Прогресс: {progress}/{target}",
  "Could not save name. Try again.": "Не удалось сохранить имя. Попробуйте ещё раз.",
  "Telefon nomery": "Номер телефона", "Parol": "Пароль", "Paroly täzeden ýazyň": "Повторите пароль",
  "Inviter phone number (optional)": "Номер пригласившего",
  "Çakylyk linki ýa-da kody (islege görä)": "Ссылка или код приглашения (необязательно)", "Akkaunt düzmek": "Создать аккаунт",
  "Oýnamak üçin registrasiýa ediň": "Войдите в игру по номеру и паролю", "iň azyndan 6 simwol": "не менее 6 символов", "Ýene bir gezek": "Ещё раз",
  "Parollar gabat gelenok": "Пароли не совпадают", "Garaşýaň…": "Подождите…", "Registrilenmek": "Зарегистрироваться",
  "Loading game": "Загружаем игру", "Ready for a": "Готов к ярким ходам?",
};

export function tr(language: Language, key: string) {
  if (language === "ru") return ru[key] ?? key;
  if (key === "Your game name and phone number will be visible to the admin in the game.") return "Oýunçynyň ady we telefon belgisi oýundaky admin üçin görüner.";
  if (key === "Withdrawal request sent.") return "Ýüz tutma saklandy, admin ony oýunda görer. Pul wagtlaýyn saklanýar.";
  if (key === "Withdrawal requests") return "Pul çykarmak üçin ýüz tutmalar";
  if (key === "No pending withdrawal requests.") return "Garaşylýan ýüz tutma ýok.";
  if (key === "Accept") return "Kabul et";
  if (key === "Reject") return "Ýatyr";
  if (key === "Processing...") return "Işlenýär...";
  if (key === "Could not process withdrawal request.") return "Ýüz tutmany işläp bolmady.";
  if (key === "Funds are reserved while the request is reviewed.") return "Ýüz tutma seredilýänçä pul wagtlaýyn saklanýar.";
  if (key === "Withdrawal amount") return "Çykarmak üçin pul möçberi";
  if (key === "Request withdrawal") return "Pul çykarmak üçin ýüz tut";
  if (key === "Sending withdrawal request...") return "Ýüz tutma iberilýär...";
  if (key === "Could not submit the request. Check the amount and try again.") return "Ýüz tutmany iberip bolmady. Möçberi barlap, täzeden synanyşyň.";
  if (key === "Inviter phone number (optional)") return "Çagyryjynyň telefon belgisi";
  if (key === "Invited players") return "Çagyrylan oýunçylar";
  if (key === "Loading referrals...") return "Çagyrylanlar ýüklenýär...";
  if (key === "No referrals yet.") return "Siziň linkiňiz arkaly entek hiç kim hasaba alynmady.";
  if (key === "Ads watched: {count}/50") return "Görlen mahabatlar: {count}/50";
  if (key === "Reward paid: 2 m") return "2 m bonus goşuldy";
  if (key === "Reward pending: {remaining} ads left") return "Bonusa çenli galan mahabat: {remaining}";
  if (key === "Средний") return "Orta";
  if (key === "Сложный") return "Kyn";
  if (key === "Экстрим") return "Ekstrim";
  if (key === "Gapjykdaky balans") return "Gapjykdaky balans";
  if (key === "Wallet +{reward} m") return "Gapjyga +{reward} m goşuldy";
  if (key === "Rewards: 1,000 → 1 m · 2,000 → 2 m · 3,000 → 3 m") return "Baýraklar: 1,000 → 1 m · 2,000 → 2 m · 3,000 → 3 m";
  if (key === "Synag netijesi: {score}") return "Synag netijesi: {score}";
  if (key === "Soňky ädimi yzyna al (reklama bilen)") return "Soňky ädimi yzyna al (reklama bilen)";
  if (key === "Reklama görüp dowam et") return "Reklama görüp dowam et";
  if (key === "Gapjyga baýrak goşulmady. Interneti barlap, soňrak gaýtadan synanyşyň.") return "Gapjyga baýrak goşulmady. Interneti barlap, soňrak gaýtadan synanyşyň.";
  if (key === "Baýragy gaýtadan synap gör") return "Baýragy gaýtadan synap gör";
  if (key === "Ad is loading...") return "Mahabat ýüklenýär...";
  if (key === "Please wait while the ad loads") return "Mahabatyň ýüklenmegine garaşyň...";
  if (key === "Save name") return "Ady üýtgetmek";
  if (key === "Saving name...") return "Ady ýazdyrylýar...";
  if (key === "Name saved") return "Ady ýazdyryldy";
  if (key === "Could not save name. Try again.") return "Ady ýazdyryp bolmady. Täzeden synanyşyň.";
  if (key === "Pauza") return "Pauza";
  if (key === "Sež") return "Pauza";
  if (key === "bloklary yar, yeniji bol, bayrak gazan") return "bloklary yar, yeniji bol, bayrak gazan";
  if (key === "Daily leaderboard") return "Gündelik reýting";
  if (key === "All-time top") return "Ähli wagtlaryň topy";
  if (key === "No all-time records") return "Entäk rekord ýok";
  if (key === "Has ýazgy ýok") return "Entäk ýazgy ýok";
  if (key === "Daily leaderboard reward") return "Gündelik reýting baýragy";
  if (key === "Reward notifications") return "Baýrak bildirişleri";
  if (key === "No reward notifications.") return "Entäk baýrak ýok.";
  if (key === "Daily task draw reward") return "Gündelik ýumuşlaryň oýny baýragy";
  if (key === "Wallet credit") return "Gapjyga pul goşuldy";
  if (key === "Ad view notifications") return "Mahabat görşüniň bildirişleri";
  if (key === "No ad view notifications.") return "Entäk mahabat görlenok.";
  if (key === "Ad views: {count}") return "Mahabat görlen sany: {count}";
  if (key === "Add leaderboard points") return "Reýtinge oçko goş";
  if (key === "Added points appear in today's rating and the all-time top.") return "Goşulan oçkolar şu günüň reýtinginde we ähli wagtlaryň topunda görüner.";
  if (key === "Player") return "Oýunçy";
  if (key === "No players found") return "Oýunçy tapylmady";
  if (key === "Today") return "Şu gün";
  if (key === "All-time") return "Ähli wagt";
  if (key === "Points to add") return "Goşuljak oçko";
  if (key === "Add points") return "Oçko goş";
  if (key === "Adding...") return "Goşulýar...";
  if (key === "Points added: {points} · Today: {daily} · All-time: {allTime}") return "Goşuldy: {points} · Şu gün: {daily} · Ähli wagt: {allTime}";
  if (key === "Could not add points.") return "Oçko goşup bolmady.";
  if (key === "You received {reward} m") return "Gapjyga {reward} m goşuldy";
  if (key === "Daily tasks") return "Şu günüň ýumuşlary";
  if (key === "Oýnamak üçin registrasiýa ediň") return "Nomer we parol bilen oýuna giriň";
  if (key === "Play 10 games") return "10 oýun oýna";
  if (key === "Score 2222 points") return "2222 we köp oçko ýygna";
  if (key === "Score 3333 points") return "3333 we köp oçko ýygna";
  if (key === "Make 5 double combos") return "5 gezek 2× kombo et";
  if (key === "Make 3 triple combos") return "3 gezek 3× kombo et";
  if (key === "Daily task draw info") return "Her ýumuş üçin — 1 bilet. 5 ýumuşyň hemmesi üçin — ýene 1 bilet. Oýunda 3-e çenli ýeňiji, her biri 5 m.";
  if (key === "Completed") return "Ýerine ýetirildi";
  if (key === "Reward: {reward} m") return "Baýrak: {reward} m";
  if (key === "Progress: {progress}/{target}") return "Öňe gidiş: {progress}/{target}";
  if (key === "Ad unavailable. Watch the ad to start the game.") return "Mahabat elýeterli däl. Oýuna başlamak üçin mahabaty görüň.";
  if (key === "Отлично!") return "Gowy!";
  if (key === "Ваш первый ход") return "Ilkinji ädimiňiz";
  if (key === "Продолжайте заполнять ряды и столбцы.") return "Setirleri we sütünleri doldurmagy dowam ediň.";
  if (key === "Перетащите любую фигуру из нижней панели на поле.") return "Aşakdaky figuralaryň birini meýdana süýşüriň.";
  if (key === "Loading game") return "Oýun ýüklenýär";
  if (key === "Ready for a") return "Oýna taýynmy?";
  return key;
}

export function dailyDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function dailySeedFor(day: string) {
  let seed = 2166136261;
  for (let index = 0; index < day.length; index++) {
    seed ^= day.charCodeAt(index);
    seed = Math.imul(seed, 16777619);
  }
  return seed >>> 0;
}
