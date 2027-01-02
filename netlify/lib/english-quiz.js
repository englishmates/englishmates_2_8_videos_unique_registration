// Original English practice questions. Keep each row as prompt, answer, three distractors, explanation.
const { randomInt } = require('crypto');

const source = `#Subject and verb agreement
Every student in the class ___ a notebook.|has|have|having|are having|Every student is singular.
My brother and sister ___ in Jaipur.|live|lives|living|is live|A plural subject takes the base present form.
The list of topics ___ on the desk.|is|are|were|be|The subject is the singular noun list.
Neither of the two answers ___ correct.|is|are being|be|have|In formal agreement, neither is singular.
The results of the survey ___ encouraging.|are|is|has|be|The subject results is plural.
Each of the speakers ___ given five minutes.|was|were|have|be|Each takes a singular verb.
The teacher, along with her assistants, ___ arriving soon.|is|are|have|be|The phrase along with does not change the singular subject.
Either the manager or the assistants ___ attending.|are|is|has|was|The verb agrees with the nearer plural subject.
A number of learners ___ requested extra practice.|have|has|is|was|A number of takes a plural verb.
The number of learners ___ increased this month.|has|have|are|were|The number is singular.
#Tenses
Yesterday, we ___ the lesson at noon.|finished|finish|have finish|finishing|A finished past time takes the simple past.
She ___ English every evening.|practises|practise|practising|have practised|Use the third person singular present for a routine.
Listen! The children ___ a song.|are singing|sing|sang|have sang|The present continuous describes an action happening now.
I ___ this book since Monday.|have been reading|am reading|readed|had read|The present perfect continuous connects a continuing activity to the present.
By the time we arrived, the film ___.|had started|has started|starts|is starting|The past perfect marks the earlier past action.
At 8 last night, I ___ dinner.|was cooking|am cooking|have cooked|will cook|The past continuous describes an action in progress at a past time.
By Friday, we ___ the report.|will have submitted|submit yesterday|have submit|had submitting|The future perfect describes completion before a future point.
She ___ to London twice this year so far.|has been|had be|is going yesterday|was been|Use the present perfect for experience in an unfinished period.
When I called, he ___ for the bus.|was waiting|is waiting|has wait|will waited|The past continuous gives background to a past event.
I will call you when I ___ home.|get|will get|getting|got tomorrow|Use the present simple in this future time clause.
#Articles and determiners
He is ___ honest person.|an|a|the only|no article|Honest starts with a vowel sound; an fits the intended sentence.
She bought ___ umbrella because it was raining.|an|a|no article|many|Use an before a vowel sound.
There is ___ milk left; we should buy some.|little|few|many|several|Little describes a small amount of an uncountable noun.
Could I have ___ information about the course?|some|an|a|many|Information is uncountable here.
We waited for ___ hour.|an|a|many|these|The h in hour is silent.
There are ___ mistakes in this draft than in the first.|fewer|less|little|much|Fewer is used with countable plural nouns.
I have visited ___ United Kingdom once.|the|a|an|no article|Country names such as the United Kingdom take the.
Every learner should bring ___ own notebook.|their|them|they|themselves|Singular their can refer to every learner.
Only ___ seats remain, so book soon.|a few|a little|much|little|A few is used with countable plural nouns.
She studies at ___ university near her home.|a|an|many|no article|University begins with a consonant sound.
#Prepositions
She is interested ___ learning French.|in|on|at|of|The adjective interested takes in.
The class starts ___ 9 a.m.|at|on|in|by the|Use at for a clock time.
The workshop is ___ Monday.|on|in|at|for|Use on with days.
He has worked here ___ 2022.|since|for|during|from|Since introduces a starting point.
Please submit the form ___ Friday at the latest.|by|until|during|since|By marks a deadline.
The keys are ___ the drawer, beside the pens.|in|at|onto|across|In indicates the keys are inside the drawer.
She apologized ___ arriving late.|for|to|on|with|Apologize for can be followed by a gerund.
The team is responsible ___ the final report.|for|of|to|at|The phrase is responsible for.
We discussed the proposal ___ detail.|in|on|at|into|In detail means with careful attention to details.
The bridge runs ___ the river, connecting both banks.|across|through|among|within|Across describes movement from one side to the other.
#Conditionals
If you heat ice, it ___.|melts|melted|would melt|had melted|The zero conditional uses present forms for general truths.
If it rains tomorrow, we ___ indoors.|will practise|practised|would have practised|practising|The first conditional uses will in the result clause.
If I had more time, I ___ another language.|would learn|will learn|had learned|am learning|The second conditional uses would for an unreal present situation.
If she had left earlier, she ___ the bus.|would have caught|will catch|would catch tomorrow|had catching|The third conditional uses would have plus a participle.
Unless you hurry, you ___ the train.|will miss|would have missed|missed yesterday|had miss|Unless means if not; the first conditional fits the future result.
If the alarm rings, ___ the door.|check|checked|would check|had checked|An imperative can follow an if clause.
If I were you, I ___ to the tutor.|would speak|will spoke|had speaking|am spoke|If I were you is used for advice.
If they had saved more, they ___ a larger room now.|could afford|will afford|had afforded yesterday|are affording|A past condition can have a present result.
You can join the session ___ you register first.|provided that|despite|because of|in spite of|Provided that introduces a condition.
Had we known about the delay, we ___ sooner.|would have called|will call|would call tomorrow|had calling|Inverted had we known introduces a past unreal condition.
#Modals and polite requests
___ you please open the window?|Could|Must to|Are you to|Do you can|Could you please is a polite request.
You ___ wear a helmet here; it is required.|must|might|could|would|Must expresses a requirement.
It is cloudy. It ___ rain later.|might|must not|has to|ought|Might expresses possibility.
You ___ bring a laptop; computers are provided.|do not need to|must not|cannot|must|Do not need to means there is no requirement.
You look tired. You ___ take a break.|should|must to|can to|might to|Should is commonly used for advice.
When I was six, I ___ swim.|could|can to|may to|must have|Could can express past ability.
The lights are off and the door is locked. They ___ have gone home.|must|should to|can to|ought|Must have expresses a strong deduction about the past.
You ___ have told me sooner; I could have helped.|should|will|must to|can to|Should have describes a past action that was advisable.
___ I ask a question before we continue?|May|Must to|Am I can|Do I might|May I is a polite way to ask permission.
The document ___ be ready by noon, but I am not certain.|should|must to|can to|ought|Should can express an expectation.
#Sentence structure
Could you tell me where ___?|the library is|is the library|does the library|the library does|Indirect questions use subject before verb.
She enjoys ___ novels on the train.|reading|read|to reading|reads|Enjoy is followed by a gerund.
I decided ___ early.|to leave|leaving|leave|left|Decide is followed by a to-infinitive.
Despite ___ tired, he finished the task.|being|he was|be|to be|Despite takes a noun or gerund, not a finite clause.
The woman ___ teaches us is from Pune.|who|which|whose she|whom she|Who introduces a relative clause about a person as subject.
The book ___ I borrowed is on the table.|that|where|whose it|who|That can introduce a defining relative clause for a thing.
I had my laptop ___ yesterday.|repaired|repair|repairing|to repair|Have something done describes a service performed by someone else.
Not until the bell rang ___ the students leave.|did|do|have|were|A fronted not until clause triggers inversion in the main clause.
The more you practise, ___ it becomes.|the easier|easier than|the easiest|more easy than|The more … the easier expresses a linked change.
She spoke slowly so that everyone ___ understand.|could|must to|can to|would to|So that can introduce a purpose clause with could.
#Vocabulary and collocations
Which word means easy to understand?|Clear|Scarce|Rough|Narrow|Clear means easy to understand.
Which word completes the phrase: make a ___?|decision|homework|progresses|mistaken|Make a decision is a common collocation.
A reliable person is someone who ___.|can be trusted|speaks very loudly|never asks questions|works only at night|Reliable means dependable.
Which word means a short written account of the main points?|summary|appendix|signature|greeting|A summary gives the main points briefly.
Which phrase is closest to postpone?|put off|put out|put up|put down|Put off means delay until later.
Which word best completes: pay ___ to the instructions?|attention|noticeful|memory|regardful|Pay attention is a fixed collocation.
What does feasible mean?|Possible and practical|Very expensive|Already completed|Hard to describe|Feasible means possible to do successfully.
Which word is closest to ambiguous?|Open to more than one meaning|Exact and measurable|Impossible to change|Pleasant to hear|Ambiguous language can have multiple interpretations.
Which word completes the phrase: draw a ___ from the evidence?|conclusion|permission|occasion|permission slip|Draw a conclusion means arrive at a judgment.
What does mitigate mean?|Reduce the severity of|Explain in detail|Increase the speed of|Ignore completely|Mitigate means make a negative effect less severe.
#Spoken English
A friend says, “Thanks for helping.” What is a natural reply?|You are welcome.|I am thank.|Please thanked.|You welcome me.|You are welcome acknowledges thanks naturally.
Someone says, “Could you repeat that?” What are they asking?|Say it again.|Speak more quietly forever.|Write a new question.|End the conversation.|Repeat means say the same thing again.
A colleague asks, “Are you free at four?” You are busy. What is a natural reply?|I have a meeting then. Could we try five?|Yes, I free busy.|No, you cannot ask.|I am meeting four free.|A clear alternative time makes the reply useful.
Which reply politely disagrees in a discussion?|I see your point, but I have a different view.|You are wrong, end of story.|That is nonsense.|I refuse your words.|Acknowledge the view and offer your own.
What is a natural way to ask for clarification?|Could you explain what you mean?|What you meaning is?|Tell meaning now.|You explain it, must?|Could you explain is a polite clarification request.
Which phrase politely interrupts a meeting?|May I add something?|Stop talking, I speak.|I interrupt you now.|Listen to me immediately.|May I add something asks for a turn politely.
A customer says the order is late. Which response is most helpful?|I am sorry about the delay. Let me check.|That is not my problem.|You ordered it wrong.|Wait and do not ask.|Acknowledge the issue and offer a next step.
How would you politely decline an invitation?|Thank you for inviting me, but I cannot make it.|No, your invitation is bad.|I not coming you.|Cancel your invitation to me.|A brief thank you and clear decline sound natural.
Which phrase introduces a different opinion in an interview?|In my experience, there is another approach.|You are obviously mistaken.|Everyone else is wrong.|That is a silly question.|A measured phrase introduces a different view professionally.
What does “Could we reschedule?” usually mean?|Can we arrange another time?|Can we end every meeting?|Can we change the subject?|Can we start immediately?|Reschedule means arrange a different time.
#Reported speech
Riya said, “I am tired.” Choose the usual backshifted report.|Riya said that she was tired.|Riya said that I am tired.|Riya said that she were tired.|Riya said she be tired.|With a past reporting verb, am commonly shifts to was.
He asked, “Where do you live?” Choose the reported question.|He asked where I lived.|He asked where did I live.|He asked where do I live.|He asked where was I live.|Reported questions use statement word order.
She said, “I will call tomorrow.” In a later report, she said she ___ call the next day.|would|will have to|shall to|would to|Will commonly shifts to would in reported speech.
The teacher said, “Please sit down.” Choose the report.|The teacher asked us to sit down.|The teacher asked that sit down.|The teacher told us sitting down.|The teacher said us sit down.|A request can be reported with ask + object + to-infinitive.
He said, “I have finished.” With backshift, he said he ___.|had finished|has finish|is finished|will finish|Present perfect commonly shifts to past perfect.
She asked, “Are you ready?” Choose the report.|She asked if I was ready.|She asked was I ready.|She asked that am I ready.|She asked if was ready I.|Use if or whether for a reported yes or no question.
“Do not touch the screen,” he said. Choose the report.|He told me not to touch the screen.|He told me do not touched the screen.|He said me not touch screen.|He told that not touching.|A negative instruction uses told + object + not to.
Maya said, “I can help.” With backshift, Maya said she ___.|could help|can helped|could helped|would helping|Can commonly shifts to could.
He asked whether we ___ the address.|knew|did we know|do we knew|were know|Reported questions do not use question inversion.
She said, “I met him yesterday.” In a later report, she said she had met him ___.|the day before|tomorrow|next week|right now|Yesterday often becomes the day before in a later report.
#Voice and sentence correction
The committee approved the plan. Choose the passive form.|The plan was approved by the committee.|The plan approved the committee.|The plan is approve by the committee.|The committee was approving plan.|The past simple passive uses was or were plus a participle.
The emails ___ every morning.|are checked|is checked|are check|has checked|A plural subject takes are plus the past participle in the passive.
Someone has completed the form. Choose the passive form.|The form has been completed.|The form has completed.|The form was completing.|The form have been complete.|The present perfect passive is has been plus a past participle.
Choose the correct sentence.|She does not like coffee.|She does not likes coffee.|She do not like coffee.|She not does like coffee.|After does not, use the base form.
Which sentence uses an uncountable noun correctly?|The advice was helpful.|The advices were helpful.|An advice was helpful.|The advice were helpful.|Advice is uncountable and takes a singular verb.
The letter must ___ today.|be sent|sent|be send|have send|A modal passive uses be plus the past participle.
Choose the sentence with correct parallel structure.|She likes reading, writing and speaking.|She likes reading, to write and speaking.|She likes read, writing and to speak.|She likes reading, wrote and speaks.|Parallel lists use matching grammatical forms.
Which sentence has a clear modifier?|Walking to class, I saw a rainbow.|Walking to class, the rain started.|Walking to class, the bus was late.|Walking to class, the bell rang.|The person walking should be the subject of the main clause.
Which sentence correctly uses a semicolon?|The lesson ended; the students left.|The lesson; ended early.|The; students left.|Because; the students left.|A semicolon can join two closely related independent clauses.
Choose the correct sentence.|There are fewer errors in this version.|There is fewer errors in this version.|There are less error in this version.|There were much errors in this version.|Errors is countable and plural, so fewer and are fit.
#Phrasal verbs and idioms
Please ___ the music; it is too loud.|turn down|turn up|put on|take off|Turn down means reduce the volume.
I need to ___ this word in a dictionary.|look up|look after|look into|look out|Look up means find information in a reference source.
The flight was ___ because of fog.|called off|called on|called up|called in|Called off means cancelled.
Can you ___ my plants while I am away?|look after|look up|look down|look over at|Look after means take care of.
We have run ___ of paper.|out|away|over|up|Run out of means have none left.
What does “break the ice” mean?|Start a friendly conversation|Damage a frozen surface in every context|End a meeting early|Make someone angry|The idiom means ease initial social tension.
She finally ___ up with a good idea.|came|went|took|brought|Come up with means produce an idea.
What does “on the same page” mean?|Agree about the situation|Read the same book only|Work in different places|Forget the plan|The idiom means share an understanding.
We need to ___ the issue before the meeting.|bring up|bring out of|take over from|put up with|Bring up means introduce a topic.
What does “keep an eye on” mean?|Watch carefully|Look away|Forget about|Explain again|Keep an eye on means monitor something.
#Reading and exam skills
Read: “The shop opens at 10 on Sundays.” When does it open on Sundays?|10|9|11|12|The sentence states the opening time directly.
Read: “Mina missed the bus because she left late.” Why did Mina miss the bus?|She left late.|The bus broke down.|She walked to school.|She was early.|Because introduces the reason.
Read: “The library is quiet, although it is full.” What contrast is expressed?|It is full but quiet.|It is empty and noisy.|It is closed but open.|It is quiet because it is empty.|Although signals contrast.
Read: “Arun checked the figures twice before sending the report.” What is he likely trying to ensure?|The figures are accurate.|The report is longer.|The meeting is cancelled.|The file is printed.|Checking twice suggests attention to accuracy.
Read: “The notice says the workshop has been moved to Tuesday.” What changed?|The workshop date.|The workshop teacher.|The workshop fee.|The workshop topic.|Moved to Tuesday indicates a change of date.
Read: “The team postponed the event due to heavy rain.” What does postponed mean?|Moved to a later time|Cancelled permanently|Started earlier|Moved indoors|Postponed means delayed to a later time.
Read: “Although the first trial failed, the team continued.” What can we infer?|The team persisted.|The team gave up.|The team never started.|The team changed its name.|Continued indicates persistence after failure.
Read: “The author compares two methods and discusses their strengths.” What is the passage mainly doing?|Comparing methods|Telling a joke|Listing locations|Giving a recipe|The sentence describes a comparison.
Read: “The notice is provisional; the final date will follow.” What does provisional mean?|Not yet final|Already final|Incorrect by definition|Unrelated to the date|Provisional means temporary or subject to change.
Read: “Only learners who submitted the form received a confirmation.” What must be true of a learner who received confirmation?|They submitted the form.|They paid in cash.|They passed an exam.|They attended a workshop.|Only identifies submission as a necessary condition.`;

function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

let category = '';
let row = 0;
const QUESTION_BANK = source.split('\n').filter(Boolean).flatMap(line => {
  if (line.startsWith('#')) { category = line.slice(1); row = 0; return []; }
  const [prompt, answer, a, b, c, explanation] = line.split('|');
  const level = row < 3 ? 'Foundation' : row < 7 ? 'Core' : 'Stretch';
  const id = category.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + (++row);
  return [{ id, category, level, prompt, options: [answer, a, b, c], correctIndex: 0, explanation }];
});

// Shuffle once when a round is created. The stored order is shared by all players.
function shuffleQuestion(question) {
  const choices = shuffle(question.options.map((text, index) => ({ text, correct: index === question.correctIndex })));
  return { ...question, options: choices.map(choice => choice.text), correctIndex: choices.findIndex(choice => choice.correct) };
}

function selectQuestions(count, recentIds = []) {
  const recent = new Set(recentIds);
  const selected = [];
  const used = new Set();
  const categories = [...new Set(QUESTION_BANK.map(question => question.category))];
  const levels = ['Foundation', 'Core', 'Stretch'];
  const target = Math.max(0, Math.min(Math.floor(Number(count) || 0), QUESTION_BANK.length));
  // Rotate topics and levels, preferring questions neither participant has seen recently.
  for (const allowRecent of [false, true]) {
    const buckets = shuffle(categories).map(topic => ({
      topic,
      levels: Object.fromEntries(levels.map(level => [level, shuffle(QUESTION_BANK.filter(q => q.category === topic && q.level === level && !used.has(q.id) && (allowRecent || !recent.has(q.id))))]))
    }));
    let added = true;
    while (selected.length < target && added) {
      added = false;
      for (const bucket of buckets) {
        if (selected.length >= target) break;
        const preferred = levels[selected.length % levels.length];
        const level = [preferred, ...shuffle(levels.filter(value => value !== preferred))].find(value => bucket.levels[value].length);
        if (!level) continue;
        const question = bucket.levels[level].pop();
        if (used.has(question.id)) continue;
        used.add(question.id); selected.push(question); added = true;
      }
    }
    if (selected.length >= target) break;
  }
  return shuffle(selected).map(shuffleQuestion);
}

module.exports = { selectQuestions, shuffleQuestion };
