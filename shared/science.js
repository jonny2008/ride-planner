// What the Science page says about each planning rule: what the app does, what studies found and how sure we can be.
// Change an entry together with its rule in engine.js. Every paper, or only its summary, was checked before it was added,
// and `full` says which. A paper goes in only after its DOI, title and any retraction have been checked.
export const CHECKED = 'December 2026';
export const LEVELS = {
  good: ['Good evidence', 'Several studies pooled together point the same way.'],
  some: ['Some evidence', 'A few small studies support it.'],
  weak: ['Weak or mixed evidence', 'Studies disagree, or come from a different sport or question.'],
  ours: ['Our judgement', 'We found no good study. It is common practice or our own choice.'],
};
const doi = (authors, year, about, id, full = false) => ({ authors, year, about, url: 'https://doi.org/' + id, full });

export const TOPICS = [
  {
    id: 'hard', title: 'One or two hard sessions a week', level: 'some', who: 'Cyclists and skiers',
    does: 'A week with six planned hours or more has up to two hard sessions. From three to six hours it has one, and below that none. Easier weeks, and days when your recovery is low, hold it to one. It avoids putting them on back-to-back days.',
    found: 'In a seven-week study of 35 recreational cyclists, two sessions a week of 4 × 8 minutes improved fitness more than easy riding alone. 4 × 4 and 4 × 16 minutes didn’t clearly beat it. In 15 elite skiers and biathletes, two longer interval sessions a week did better than four shorter ones.',
    unsure: 'Nobody has shown that two is the right number for every rider. The hour limits and the gap between hard days are our judgement.',
    sources: [doi('Seiler and others', 2011, 'Interval length and intensity in cyclists', '10.1111/j.1600-0838.2011.01351.x'), doi('Tønnessen and others', 2020, 'Two or four interval sessions a week', '10.3390/ijerph17093190')],
  },
  {
    id: 'easy', title: 'Easy riding, and which hard sessions', level: 'weak', who: 'Cyclists, runners, rowers and other endurance athletes',
    does: 'Time outside the hard sessions is easy riding. Your top goal picks the hard ones: sweet spot, threshold, climbing repeats or short hard efforts.',
    found: 'Pooled studies compare ways of mixing easy, medium and hard training. One review of 348 athletes found no overall winner. Another found that mostly easy training with some very hard work raised peak oxygen uptake more, mainly in shorter programmes, but did no better on other measures.',
    unsure: 'We found no trial that tests sweet spot sessions as this app sets them. Matching a session to a goal, and the exact interval lengths and watts, is our judgement.',
    sources: [doi('Rosenblat and others', 2025, 'Comparing training mixes, 13 studies', '10.1007/s40279-024-02149-3'), doi('Silva Oliveira and others', 2024, 'Polarized training against other mixes, 17 studies', '10.1007/s40279-024-02034-z', true)],
  },
  {
    id: 'long', title: 'Longer rides, a step at a time', level: 'weak', who: 'Runners, not cyclists',
    does: 'The long ride goes at most 15 minutes, or a tenth, past your longest ride in the last 30 days, until it reaches your goal. It is always at least 90 minutes, even if that is a bigger jump, and at most 5 hours. With no rides recorded, there is nothing to compare with, so shorten it if it looks too much.',
    found: 'Among 5,205 runners, overuse injuries were more common after a run more than a tenth longer than any in the last 30 days.',
    unsure: 'That study watched runners and didn’t test a rule, and cycling doesn’t have the impact of running. We found no matching study of cyclists, so the step is our guess. For rides under two and a half hours it is more than a tenth. That long rides help you hold your effort late in an event makes sense, but isn’t well tested.',
    sources: [doi('Schuster Brandt Frandsen and others', 2025, 'Longer runs and injury', '10.1136/bjsports-2024-109380', true), doi('Maunder and others', 2021, 'Holding your effort late in long events', '10.1007/s40279-021-01459-0')],
  },
  {
    id: 'recovery', title: 'Changing today to match your recovery', level: 'some', who: 'Runners, cyclists and other athletes',
    does: 'Your check-in becomes a score out of 100. How your legs feel counts for 40, sleep for 35 and HRV for 25, and a heavy last week takes some off. Below 45 nothing hard is planned today, and below 65 it is less likely. After less than six hours’ sleep the score can’t go above 64.',
    found: 'In a 12-week study of 30 recreational runners, changing the plan by fatigue, soreness, HRV and heart rate cut 10 km times by 6.2%, against 2.9% for a fixed plan. Fitness measured in the lab didn’t differ. A review of 56 studies found that how athletes say they feel follows training more closely than body measurements do. Using HRV alone has not clearly beaten a fixed plan.',
    unsure: 'The score, its weights and its cut-offs are ours and haven’t been tested. Treat it as a prompt, and trust how you feel over the number.',
    sources: [doi('Nuuttila and others', 2022, 'Training adjusted to recovery in runners', '10.1249/MSS.0000000000002968', true), doi('Saw and others', 2015, 'How athletes feel against body measurements', '10.1136/bjsports-2015-094758', true), doi('Manresa-Rocamora and others', 2021, 'Training guided by HRV, 8 studies', '10.3390/ijerph181910299', true)],
  },
  {
    id: 'sleep', title: 'Sleep', level: 'good', who: 'Cyclists, triathletes and other active people',
    does: 'Sleep is part of the recovery score. Eight hours or more gets full marks, and 4 h 30 min or less gets none.',
    found: 'Across many small studies, performance the day after lost sleep was about 7 to 8% worse on average, though results varied a lot. Afternoons and evenings suffered most, and mornings little. In nine cyclists and triathletes, three nights of sleeping longer, about 8 h 24 min, improved a time trial, and three short nights made it worse.',
    unsure: 'It is clear that losing sleep hurts performance. Eight hours as full marks is our choice, because people need different amounts.',
    sources: [doi('Craven and others', 2022, 'Lost sleep and next-day performance', '10.1007/s40279-022-01706-y', true), doi('Roberts and others', 2019, 'Longer and shorter sleep in cyclists and triathletes', '10.1249/MSS.0000000000002071')],
  },
  {
    id: 'taper', title: 'Tapering before an event', level: 'good', who: 'Mostly trained men who run or cycle',
    does: 'In the week before event week your hours drop to 55%, and in event week to 45% plus the event. Hard sessions stay in the first week, with at most one in event week. The day before is easy.',
    found: 'Pooled studies found the best results from a taper of up to 21 days with 41 to 60% less training and the intensity kept up. Cuts of 20% or less, or 60% or more, didn’t clearly help.',
    unsure: 'The studies also kept the number of sessions the same, but this plan can drop one. Few women were studied. The exact percentages for each week are our choice from inside that range.',
    sources: [doi('Wang and others', 2023, 'Tapering in endurance athletes, 14 studies', '10.1371/journal.pone.0282838', true), doi('Bosquet and others', 2007, 'Tapering and performance', '10.1249/mss.0b013e31806010e0')],
  },
  {
    id: 'strength', title: 'Strength training', level: 'some', who: 'Cyclists',
    does: 'If you add a strength goal, sessions go on days that aren’t followed by a hard or long ride. The advice is two or three leg exercises, building up to heavy weights over several weeks. It drops to one session in easier and taper weeks, and none in event week.',
    found: 'Pooled studies of cyclists found that heavy lifting, 80% or more of the most you can lift once, moderately improved time trials and time to exhaustion. Most used two sessions a week for at least eight weeks. One a week was enough to keep the gains. A strength session can leave your legs worse for riding for hours or days.',
    unsure: 'The review rates its own evidence as low certainty, because the studies were small. The studies used longer sessions and gym machines, so 30 minutes is our compromise. If lifting is new to you, get someone to check your technique before adding weight.',
    sources: [doi('Llanos-Lagos and others', 2025, 'Heavy strength training in cyclists', '10.1007/s00421-025-05883-2', true), doi('Rønnestad and others', 2010, 'Keeping strength gains through the season', '10.1007/s00421-010-1622-4'), doi('Doma and others', 2017, 'Endurance after a strength session', '10.1007/s40279-017-0758-3')],
  },
  {
    id: 'draining', title: 'Draining days', level: 'weak', who: 'Active people, mostly in lab tests',
    does: 'When you mark a commitment as draining, the plan avoids a hard or long ride that day.',
    found: 'A review of 73 studies found that hard mental work slightly lowered physical performance straight afterwards.',
    unsure: 'The effect was small, and it was measured in single tests. Whether avoiding those days makes you fitter hasn’t been shown.',
    sources: [doi('Brown and others', 2019, 'Mental effort before exercise, 73 studies', '10.1007/s40279-019-01204-8')],
  },
  {
    id: 'load', title: 'Training load, fitness and fatigue', level: 'weak', who: 'Athletes in many sports',
    does: 'Your last seven days are compared with your usual week. A heavy week lowers the recovery score, and a light one raises it slightly. Trends shows a 42-day and a 7-day average.',
    found: 'Load is a handy record of how much you have done. Reviews say the 7 and 42-day windows are arbitrary, and that comparing a recent week with a longer average shouldn’t be used to predict injury.',
    unsure: 'So the app only uses it as a sign of tiredness, and never to say whether you will get hurt. The heavy and light limits, 30% above or below usual, are our choice.',
    sources: [doi('Coyne and others', 2022, 'Tracking training load', '10.1186/s40798-022-00433-y', true), doi('Impellizzeri and others', 2020, 'Problems with comparing recent and usual load', '10.1123/ijspp.2019-0864')],
  },
  {
    id: 'season', title: 'Phases and easier weeks', level: 'ours', who: 'Mostly trained cyclists and other endurance athletes',
    does: 'With an event set, training moves from base to build to peak. Until the last few weeks, every fourth week is planned at about a third below your weekly goal.',
    found: 'One review found that packing hard training into blocks did somewhat better than spreading it out, but the studies were small and of low quality. This app doesn’t use blocks. We found no trial in endurance athletes that tests an easier fourth week.',
    unsure: 'Both are common coaching practice. If you feel fresh in an easier week, riding a bit more is reasonable.',
    sources: [doi('Mølmen and others', 2019, 'Ways of ordering endurance training', '10.2147/OAJSM.S180408', true)],
  },
  {
    id: 'rest', title: 'Rest days', level: 'ours', who: '25 athletes',
    does: 'The plan keeps at least one day a week without riding, or the number you choose.',
    found: 'One small study found that illness was more common when training was heavy and much the same every day. It didn’t test rest days.',
    unsure: 'We found no trial that says how many rest days are best. One is common practice.',
    sources: [doi('Foster', 1998, 'Training load, sameness and illness', '10.1097/00005768-199807000-00023')],
  },
  {
    id: 'fuel', title: 'Eating on event day', level: 'good', who: 'Trained and active people',
    does: 'On event day the app says to start easier than feels right and to eat early.',
    found: 'In 50 of 61 studies, taking carbohydrate during exercise improved performance over water alone, and it helped more as the exercise got longer.',
    unsure: 'How much to eat depends on the ride and your stomach, so practise it in training. Starting easy is our judgement.',
    sources: [doi('Stellingwerff and Cox', 2014, 'Carbohydrate during exercise, 61 studies', '10.1139/apnm-2014-0027')],
  },
  {
    id: 'ftp', title: 'FTP estimate', level: 'weak', who: 'Trained cyclists',
    does: 'The estimate is 95% of your best 20 minutes in the last 90 days. You choose whether to use it.',
    found: 'In 23 cyclists, this agreed with a full one-hour test on average. For one rider the gap could be tens of watts.',
    unsure: 'Treat it as a starting point. If hard sessions feel far too easy or impossible, change your FTP.',
    sources: [doi('Borszcz and others', 2018, 'FTP from 20 and 60 minute tests', '10.1055/s-0044-101546')],
  },
  {
    id: 'targets', title: 'Heart rate and effort targets', level: 'ours', who: null,
    does: 'Every session can be followed by watts, by heart rate or by how hard it feels. Heart rate targets are a share of the highest heart rate you enter: 62 to 75% for steady riding, 81 to 87% for sweet spot and 86 to 93% for threshold and climbing. Short hard efforts get no heart rate target.',
    found: null,
    unsure: 'These follow training zones that coaches commonly use, and we haven’t checked them against studies. They assume your threshold is about 90% of your highest heart rate, and that differs from person to person. Heart rate also takes a minute or two to catch up. If a number and how you feel disagree, trust how you feel.',
    sources: [],
  },
  {
    id: 'indoor', title: 'Riding indoors', level: 'some', who: 'Cyclists and triathletes',
    does: 'When the weather or the dark gets in the way and you can ride indoors, the session moves inside with the same targets. Steady and long rides stop at the longest you want to ride indoors, 2 hours unless you change it.',
    found: 'Twenty cyclists rode a hard 20 minutes just as well inside as outside. In 43 triathletes, FTP was the same on average, but some were clearly better in one place than the other. In 12 riders asked to hold the same effort for 40 km, power was about a fifth lower indoors, with no wind to cool the skin.',
    unsure: 'So the watts carry over for many people, but not for everyone. If indoor sessions feel too hard, use a fan and go by effort. We found no good study of how long an indoor ride should be, or how much outdoor time it replaces, so the 2 hours is our own choice.',
    sources: [doi('Jeffries and others', 2019, 'Hard 20 minutes, indoors and outdoors', '10.1123/ijspp.2018-0539'), doi('Kowalski and others', 2024, 'FTP indoors and outdoors in triathletes', '10.23736/S0022-4707.24.15921-X'), doi('Mieras and others', 2014, 'The same effort in a lab and outdoors', '10.1519/JSC.0000000000000384')],
  },
  {
    id: 'commute', title: 'Riding to work or university', level: 'some', who: 'Healthy adults, not trained cyclists',
    does: 'If you ride there and back, those minutes count as easy riding towards your weekly hours, so the plan adds less on top. A day with only that ride still counts as a day off. Trips in weather you wouldn’t ride in are left out.',
    found: 'In a trial of 48 adults, at least 20 minutes of cycling to work a day for eight weeks improved fitness. In another trial, of 26 adults, those who cycled to work for about two and a half hours a week for ten weeks also improved.',
    unsure: 'The people in both trials weren’t training for cycling, so it may do less if you already ride a lot. Counting it as easy riding, and still calling that day a day off, are our choices. If you ride there hard, record it, and it counts as it was.',
    sources: [doi('Møller and others', 2011, 'Eight weeks of cycling to work', '10.1016/j.ypmed.2011.06.007'), doi('Novis and others', 2025, 'Ten weeks of cycling to work', '10.1002/ejsc.12289')],
  },
  {
    id: 'calendar', title: 'Calendar, weather and daylight', level: 'ours', who: null,
    does: 'Rides go in free gaps with 30 minutes kept clear on each side of a commitment. Travel to anything away from home is kept free too, and with less than two hours at home in between, you are taken to stay out. For the next few days the forecast is read hour by hour, so a ride can go in the dry part of a day. Rain, snow, ice, thunderstorms, gusts of 60 km/h and darkness move rides indoors if you can ride there. If you can’t, the plan avoids everything but rain and the dark. Missed rides aren’t all squeezed into the days left.',
    found: null,
    unsure: 'These rules are about fitting riding into your life, so we made them ourselves.',
    sources: [],
  },
];
