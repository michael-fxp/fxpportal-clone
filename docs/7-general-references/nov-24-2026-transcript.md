# Impromptu Google Meet Meeting - November 24

VIEW RECORDING:

## Meeting Purpose

Clarify the new pre-call and intake form workflow.

## Key Takeaways

- New Pre-Call Page: A new page for qualified leads will embed a video, an intake form, and a WhatsApp confirmation step.
- Goal: Increase show-up rates and pre-sell prospects to reduce the current ~51–52% drop-off rate for booked calls.
- Intake Form: This form pre-fills the closer's portal, removing manual data entry and allowing closers to focus on confirming details during the call.
- Video Highlights: A highlights link is a key indicator of prospect commitment (~70–80% of program joiners have one), not a requirement for immediate R2 storage.

## Topics

### Problem: High Call Drop-Off & Inefficient Closer Workflow

- High Drop-Off: ~51–52% of qualified leads who book calls fail to attend.
- Inefficient Closer Workflow: Closers manually re-enter prospect data into the portal, wasting time.
- Uncontactable Leads: Booked slots are wasted on prospects who cannot be reached via WhatsApp, IG, or email.

### Solution: New Pre-Call Page & Intake Form

- Pre-Call Page Components:
  - Video: A video by Jaden.
  - Intake Form: A "Player Profile" form.
  - WhatsApp Confirmation: A step to ensure contactability.
- Gating Mechanism: The intake form is unlocked by a password revealed in the video, ensuring engagement.
- Intake Form Function:
  - Pre-fills: The closer's portal, player report, and acceptance letter.
  - Reduces Friction: Allows closers to focus on confirming details (struggles, payment, program choice) during the call.
  - CV Upload: An option to upload a CV for auto-population is being explored.
- Video Highlights Link:
  - Purpose: A key indicator of prospect commitment.
  - Rationale: ~70–80% of paying customers already have a video.
  - Storage: Stored as a link, not uploaded to R2, as the prospect is not yet a paying customer.
- Player Report: A document generated from intake data for the closer to use during the call.
  - Content: Application answers, CV, video link, goals, and target leagues.
  - Caution: Wording for target leagues must be carefully managed to avoid over-promising.

### Process Improvement: Centralized Artifact Storage

- Problem: Artifacts are scattered and inaccessible due to account changes.
- Solution: Use GitHub for centralized storage and version control.
  - Rationale: Free for text/images (<1GB), with a full edit history.
  - Note: Not suitable for large video files.

### Tooling Discussion: LLM Best Practices

- Claude:
  - Prompt Refinement: Use ChatGPT to refine prompts before using Claude for final generation.
  - Task Focus: Use a separate Claude conversation for each task to maintain context and reduce hallucinations.
  - Effort Setting: Increase the "Effort" setting to "High" for complex tasks to improve output quality.
- Gemini:
  - New Model: A new model released last Saturday is effective for QA and testing.
  - Pricing: A $2.75/month promo is available, but the full price is unknown.

## Next Steps

- Nicole:
  - Finalize the intake form design, focusing on a clean, itemized format.
  - Send the pre-call page visual reference to Christian.
- Christian:
  - Download the Player Report HTML artifact.
  - Begin development of the pre-call page and intake form.

---

## Full Transcript

Impromptu Google Meet Meeting - November 24
VIEW RECORDING - 31 mins (No highlights): 

---

0:00 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Hello? Can you hear me? Yes. Perfect. Ano yung clarity date ano about pre-call page?

0:11 - Christian Pecson
  So doon sa pre-call, meron bang GHL tag doon? ever there is...

0:22 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Oo. Technically, ang makaka-receive kasi ng pre-call is yung mga qualified, qualified na nag-apply doon sa application forms natin. So I think kung ano yung tagging natin ngayon, pwede na natin siyang i-apply din.  Kasi yung pre-call page, meron na tayong existing eh. So ngayon kasi parang gire-revise ko lang siya to improve yung show-up rate.  At saka yung... Parang kapag gano'n doon sila sa call, parang sold na sila eh doon sa program natin. Hindi na kailangan masyadong...  i-benta yung program. So yun yung purpose nung pre-call.

1:06 - Christian Pecson
  So yeah, okay na ako sa pre-call. Yung intake form, ano yun?

1:12 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Iba pa ba yun sa onboarding form ng portal? Kasi diba yung onboarding natin is for, ano na, for closers.  Pwedeng pa-share ulit nung onboarding. Para lang, ano, just to make sure na parehas pa yun ang iniisip na onboarding.  Baka iba pala yung iniisip ko. Sige.

1:46 - Christian Pecson
  Open ko na lang yung portal. Para mas okay. So ito yung onboarding form ng closers portal.

2:27 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  So iba ba yung intake form na kasama ng pre-call form? Technically, ito kasing onboarding na to, parang ip-prefill siya.  Parang yung isasagot nila doon sa intake form, mapupunta kasi dito. So ganun. Ipakita ko sa'yo yung sample nung containment details.  Sige nga, pasand na.

3:00 - Christian Pecson
  ng sample.

3:03 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Pinafinalize ko pa kasi siya ngayon eh. Pero ito yung itsura niya.

3:11 - Christian Pecson
  Can you see my screen?

3:14 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Yes. Ayan. Wait lang. Nag-chat si boss. Sabihin ko na sa meeting tayo. Hmm.

3:27 - Christian Pecson
  So ito yung pre-call, ano yung pre-call form?

3:34 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Oh, wait lang, oh. Wait. As in my mind, I don't know.

3:43 - Christian Pecson
  Nag-chat ko sa si boss. Sige, okay lang.

4:05 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Ayan. So, ito yung ginagawa ko ngayon na pre-call form. So, kapag nag-apply sila sa website natin and pasado sila, so, ano kasi yun eh, automatic, nakapagka-qualified sila, nare-redirect or lumalabas na kagad yung calendar, yung calendar na makakapag-books nila.  Pero, hindi siya malalak or hindi confirmed yung schedule nila unless matapos nila itong kabuohan na ito. So, ano yung nandun sa pre-call page natin?  So, nandun yung video, yung intake form, and then yung confirmation nila sa WhatsApp. So, may iba kasing players na, ano nga, qualified dun sa application form pero hindi naman natin makontact.  So, yung ganun kasi, nasasayang yung... yung slot sa calendar ng closers natin. So, kapag gano'n na hindi sila makontact sa WhatsApp, either sa IG or sa email, inaano na, nire-release yung slot.  So, marami kasi tayong nadadrop-off na leads. So, actually, parang nasa 51, 52%. So, yun yung purpose sa naman itong pre-call page is to pre-empt para alam nila na dapat may WhatsApp kayo, dapat na-complete ninyo yung player profile, which is yung intake form.  So, nandi dito siya. Naka-embed siya dito sa page na to. So, etong intake form, lalabas lang siya kapag pinanood nila yung video ni Jaden.  Hindi nila mabubuo yung profile nila or yung intake form unless malagay nila yung yung code or yung password. So, eto.  Kapag tama, yung inano nila, yung nilagay nila ang bagal nung internet. siya. Kapag tama yung nilagay nila, magigreen.

6:04 - Christian Pecson
  Wait, magpapalit lang ako ng internet.

6:06 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Bagad eh. Sige, okay lang. Sa internet ko, nagluloko siya. Ayan. Pero okay naman yung screen ko. Nakikita mo naman siya.  Yes. Okay naman.

6:22 - Christian Pecson
  Ayan. So, ayun.

6:25 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Ito yung intake form. So, ang purpose nito is para hindi na fill out ng fill out si player na parang nakapasado na kayo.  Nakapunta ka na sa discovery call. Tapos another, ano na naman, parang another fill out naman ng form.

6:39 - Christian Pecson
  Eh parehas lang naman yung ilalagay nila.

6:42 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  So, kapag dito sa intake form nilagay nila, yung playing level, yung history, and whatnot. Mapapasok to doon sa portal demo, sa player report, sa onboarding.  Ang gagawin na lang ni Closer, once na nandun na sila son. Thank is to confirm yung ano, yung mga nilagay nila dito na struggles nila, kung ano yung preferred na payment plan nila, kung ano yung program na gusto nila, kung single ba or double window, ganun.  So, nandito siya yung intake form natin. Ayan, ang gusto kasi ni Boss is meron daw option na i-upload na lang yung CV para less friction din kasi may iba, sobrang ano nila talaga, sobrang tamad sa pagtatype, may ikulang ko lang yung details.  Kung possible, technically, i-ano na lang, ipasok na lang yung CV nito and then automatic na na mag-fill out. Pero kung sakali na wala pang CV, pwede na naman enter nila manually.  So, ito nga inaayos ko. Ang pangit kasi nung ano, parang isang block, maganda kung one line lang, one line and then add another line.  kasi yung ganito parang ang ano niya, ang mesi niya. kapag in-automate na natin. Kailangan pa siyang i-dissect ng AI.  So, ayan, alam mo.

8:09 - Christian Pecson
  Parang ano, yung sa CV generator natin, naka-itemize yung ano doon. Yung details nila.

8:19 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Yung experience, yung previous clubs nila. Parang ganun.

8:23 - Christian Pecson
  Yeah. Oo. Yun yung inaano ko dito.

8:26 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Kaya sabi ko, fina-finally. So, ayoko munang i-share kasi ang kalat pa niya. Ang kalat. Pero yun, gets mo naman yung purpose na itong pre-call at intake form natin.  Hindi sila magka-duwalay ng page. Naka-embed si intake dito.

8:43 - Christian Pecson
  Nag-make sense na yung idea. Ito din siguro yung sinabi ni Jada na i-lessen yung fiction sa closer. Once na meron ng pre-call at saka intake, konti na lang yung e ...  ... if you fill in ng closer sa portal, yung mga checkboxes na lang. Since yung details, yung meron ba ang ano dito?  Upload ng highlights? Oo, nandito din siya.

9:16 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Wait, dito ata rin. So, paano pala yan?

9:20 - Christian Pecson
  Kasi link lang ba? Yung sa highlights?

9:28 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Kasi, bakit mo pala natanong if link lang siya yung sa highlights? Kasi, ha-handle na ng portal. Meron kasi tayong workflow sa portal na ano.

9:41 - Christian Pecson
  Once nasa highlights na sila, dun sa player portal, pwede nila upload yung video mismo. Since, isave natin yun sa R2.  Oo, mas malakas.

9:57 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Sa cloudflare. For this specific scenario, since ano pa lang, hindi pa natin sure kung magjo-join sila sa program or not.  Not necessary na ma-upload na kaagad sa startage yung video nila. Kasi hindi pa natin alam kung magla-lock-in ba sila, kung magbabayad sila or hindi.  Yung purpose nung paghingi natin nung video nila or nung highlights is to make sure na meron na talaga. Kasi nung inalag...  in-analyze namin yung numbers nung mga nagjo-join talaga sa program. Yung talagang decidido talaga na magjoin. Almost 70 or 80% sa kanila nag-confirm na meron na silang video.  So parang sa amin, key indicator yun na etong paong to, may video, mataas yung chance na magjo-join talaga sa program.  So yun lang yung purpose nun. That's why we're asking for their link. Pero hindi pa natin automatic na ipapasok pa sa ano.  ano? sa R2 natin, sa storage. Ah, okay, copy. Sige. Makes sense. So, parang ano lang... Bakit ginihing?

11:09 - Christian Pecson
  Ah, Parang ano lang, shop pala, parang filter lang na... Ah, yun nga, ang yung sabi mo, parang indicator lang pala yung ano, video highlights.  Okay? It makes sense.

11:22 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Yeah.

11:23 - Christian Pecson
  Then, ano pala, yung ano, okay naman pala sa ano, merong video highlights sa portal kasi yun yung final bike clips naman yun.

11:35 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Oo. Tama. Ano yun?

11:37 - Christian Pecson
  Kasi for ano na talaga yun eh, para na yun sa mga nagbayad na... So, once naman na...

11:43 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Kasi diba ito is, parang, itong intake form is para ma-fill out na yung acceptance letter or letter of acceptance.  Medyo nagkakabalik-baliktad siya sa mga documents natin pero same lang yun eh. Letter of acceptance or acceptance letter. Yung player...  report, yung sa closers natin, yung onboarding, yun yung purpose neto. At least, ma-prefill na yun before yung call natin.  Kaya, inaano ko, medyo okay. lang. Ano mention mo yung player report? Ano yung, ano, anong itsura ng player report?

12:18 - Christian Pecson
  Ah, yun yung na-discuss natin last time.

12:22 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Wait lang. I-open ko siya ulit. On-boarding. sige.

12:28 - Christian Pecson
  Eh, pare-call lang, please.

12:32 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Noong nag, ano kasi kami, noong nagpalit kami ng ng ng account sa cloud, nagka-jumble-jumble na yung mga artifacts hindi na mabuksan.  Ah, eto. Puti na lang din-download ko siya. Ah, eto yung player report. So, nandito yung application and intake answers nila, yung CV, whether therefore, you go author?  they uploaded or tinite nila manually. Kung meron man silang clips or video, nandito na din.

13:06 - Christian Pecson
  Ayan, agent passport, nandito naman siya sa application. Goals and preferred countries.

13:12 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Ayan, nandun to sa intake form din. Ayan, target leagues. Ito yung diniscuss, ito yung klinarify ko kay Jaden kahapon, yung sa target league natin at quota rules.  So, yun pa yung isa pa actually na pinag-iisipan ko pa kung paano eh. kasi kailangan natin maging careful nga.  Kasi baka mamaya sabihin natin, oh mapupunta ka sa league one. Tapos in reality, after nilang kausapin yung closer, medyo hindi pala fit dun sa ano nila.  So inaano ko pa siya yung wording nito na medyo maingat tayo sa wording nito eh. Okay. Ito yung kanalabasan niya.  Ito ginagawa ko rin ito, yung case study label. yung player report. Ayan. So, ito yung hopefully, kung technically possible, magkaroon sana tayo ng sa portal demo para habang pinapakita ito ni Closer.  Ayan. The live report is generated from FXP's own knowledge and reviewed by Closer. Tapos itapakita during the call. Ayan.  Ito yung level mo ngayon. Ito yung preference mo. Bakit hindi namin siya supported si Spain? Kasi baka mamaya, Asian passport lang pala meron ka.  Ito yung targets nila. So, ito rin yung nalabasana idea doon sa portal. Portal demo. Ito siya. Ayan. Portal demo.  Meron na kong ginawa actually na ano, wait. I-share ko lang yun. yung image, baka maka, maka-help din siya. Kasi ako, visual din ako na, ano eh, visual person din ako.  Kung hindi ko nakikita, hindi ko siya nag-i-gets. I-send ko sa'yo, kasi meron akong ginawa na, parang step by step niya, pero black and white lang yun.  Para lang nakita ko talaga, kung ano yung flow, nung ano natin. Share ko siya mamaya, nasa chat GPT, parang wala pala ito sa cloud.

15:28 - Christian Pecson
  Nasa ko yung visual eh, kahit pa merong diagram, para ang galing maintindihan. Anyway, ano pala Nicole, wala na din akong access sa, dito, yung artifact.  Pwede i-send mo na lang sa'kin yung file, para meron na akong copy.

15:45 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Naka-HTML, okay. Yes, mas okay yan.

15:51 - Christian Pecson
  Pwede pala yun, nakakalimutan ko. I-download ito na lang kung merong artifact. yung iba nga rin na ano ko eh, na hindi ko na,  habol kasi nag-close na ng account din si EJ.

16:03 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Then, yung mga ibang artifacts niya nandun sa Luma. It's okay sana pag na-save sa GitHub yung artifacts.

16:13 - Christian Pecson
  Yung GitHub para siyang Google Drive. Yun yung ginagamit natin sa portal actually. Free ba yun?

16:20 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Free yan. Pwede natin save lahat ng artifacts at saka meron siyang... naman.

16:28 - Christian Pecson
  Naroon tayong company account ba? Yun yung ginagamit ko sa portal. Standard naman yun for version control sa development side.  Ano lang siya isipin ko ng GitHub para siyang Google Drive.

16:49 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Nakita mo yung version history sa Google Doc. Yan.

16:56 - Christian Pecson
  Every time na i-update mo yung file makita mo yung anayom. previous updates since every time, every time na i-save mo.

17:04 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Meron siya ang edit history.

17:10 - Christian Pecson
  Mas okay yung sa iban ng artifacts.

17:17 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Or pwede naman sa Lark Drive na lang para mas ano.

17:22 - Christian Pecson
  Pero si Lark kasi ano siya eh, 100 gig.

17:26 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  I mean not bad, pero kung madami kasi tayong mga images, videos, yun ang medyo mabigat ang ano eh. Mas okay sa github, free lang.

17:37 - Christian Pecson
  Basta walang videos, okay lang.

17:40 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Only, ano doon?

17:41 - Christian Pecson
  Only save ng images doon. Ah, okay.

17:46 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Kaya pala kapag ginagamit yung repository ni github, wala siyang ano. Kasi nagta-try akong maggawa ng videos eh, sa sa cloud, pero nakakonect siya kay github.  Wala halos Bawa sa tokens kapag kagalong.

18:02 - Christian Pecson
  Text-based lang kasi lahat yung yun yung pinaka-light na yung data source ng cloud, github. Actually, madabi din ako kung ginagamit na na references sa github na ginagamit natin sa software.

18:24 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Nice.

18:25 - Christian Pecson
  Hindi ko pa na-explore masyado yun sa github. Sige na.

18:31 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Para siyang yung github pala para lang siyang google drive for developers.

18:40 - Christian Pecson
  Pero wala, in free siya.

18:42 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Lahat-lahat.

18:45 - Christian Pecson
  Yes, as long as hindi ka mag upload ng large files yung mga videos na more than 1 gig. Okay lang yan?  Oo.

18:53 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Three. So, yung mga text-text lang. Oh. The best yun. Pag-text lang.

19:01 - Christian Pecson
  Or images.

19:05 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Ayan. Ayan, Chris, sinand ko sa ano natin, sa back-end. Can you check kung ano? Sige.

19:16 - Christian Pecson
  Ayan, okay. Meron din ko pa lang ano-anong mac-up.

19:21 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Okay, yan. Oo. Ano mo ginawa to? Sa clodin ko? GPT. Hindi, mas ano ko sa GPT. Kapag na-form ko na yung design na gusto ko.  Okay, chat GPT. Okay na yung prompts. Tsaka ako siya binabagsak kay clod kapag ka-polish na. Ganun. Same na tayo ng workflow.  GPT din taga-gawa ko ng ano, taga-refine ng prompts. Taga-refine lang ng prompts.

19:52 - Christian Pecson
  Sa design, clod pa rin eh. Mas okay yung clods na ko pa siya gusto.

19:58 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Na-fine-tune. Kasi sa akin yung, ano, yung, yung Claude. Turuan mo nga ako. Baka may mga skills. Hindi mo kaya.

20:07 - Christian Pecson
  Hindi ko sa tolo gumawaan na yung stress nga ako.

20:10 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Nadami.

20:12 - Christian Pecson
  Para maano mo, meron kasing, ano, kailangan mo turuan talaga ang Claude from scratch. Kailangan ka, ano, kailangan mo gumawa ng research para, familiar ka sa, ano, parang drawing board.  Anong tawag doon? Dashboard, whiteboard, sa ano?

20:34 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Parang whiteboard.

20:35 - Christian Pecson
  Paste mo lahat doon ng, ano, references. Pwede yun sa, pwede naman lagay mo sa Google Doc. Paste mo lang yung mga nakita mong design.

20:48 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Iin.

20:49 - Christian Pecson
  Then, ano mo, i-feed mo yun kay Claude. At ipareplicate mo sa kanya. kanya. Tal

21:01 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  ayun, pero kasi may time na ano, for example yung sa workflows parang ano, isang oras ko na siyang pina-fine-tune kasi bagong bagong workflow, bagong mapping siya, so ipapa-analyze ko sa kanya yung dati, tapos ito yung mga kailangan magbago, so meron siyang i-recommend na step by step shucks, pinalo ko yung mga 2 hours ko at ang pinalo yun, tapos na-realize ko na teka, parang may mali dun sa ano niya sa process niya, tapos nung kinole-out ko siya, biglang you're right, I'm sorry ano ba, akakainit meron time na nag-hallucinate yung ano, yung meron nga akong ano eh, verification doon, madami kasing ano, madami kang gagawin para ma-correct mo yung direction ng Claude, so ano ba yung ginagamit mo ng model sa Claude opus or sonnet?  yung ano, yung opus yung Pinaka ano, diba? Yung highest. Yun yung pala dito. Fable yung highest. Yun yung pinaka ano, pinakamahal.  Na-included din sa standard.

22:10 - Christian Pecson
  Na-included sa standard. Opus.

22:13 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Opus. Plus, okay. Wala na.

22:17 - Christian Pecson
  Pag, ano, masyadong malaking task, taasan mo lang yung effort. Merong effort dun. Usually, yung default niyan, naka-medium. Sat mo lang sa high.

22:28 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Yung, nakakalimutan ko eh.

22:34 - Christian Pecson
  Yung effort. Yung model, napapalitan ko siya.

22:37 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Pero yung effort, nakakalimutan ko. Siguro yun yung madalas naghahalusinate sa akin.

22:42 - Christian Pecson
  At saka ano, mas okay pag sa isang ano, sa isang convo sa Claude, huwag mo i-switch ang model para ano, para ma-maintain niya lang yung context niya.  At less hallucination. For example, sa design ng ay yun, mobile mac-up. Let's say, yung player report. Gawan mo siya ng separate, ano, isang convo lang, at saka isang model ang gamitin mo doon.  Let's say, opus-medium. At yun ang gamitin mo. If ever na may, ano ka, na may, kung gusto mong gumamit ng sonat, create ka lang ng bagong, ano, convo sa cloud.  Para hindi ma, ano, hindi ma, hindi hindi madagdagan yung, hindi madagdagan yung, ano, anong tawag ba? Para ma, nakafocus lang yung, ano, yung, yung isang convo sa isang task.  Parang, ano, mas maganda, ano, isang task, isang, isang convo sa cloud, para mas, ano, less yung hallucination. Yun yung, ano, ko, eh.  Yun yung, Finaintune ko. Ginagamit natin ngayon sa portal.

24:09 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Sige. Tsaka meron din meron din akong sinatap ko.

24:17 - Christian Pecson
  If ever may instruction yung Claude, pwede siyang pwede mo siya gamitan ng remote control. Download ka lang ng Claude and Chrome.

24:28 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  At pagdawa mo sa kanya. Oo. Na-try ko yun. Grabe. Nakakatakot. Nakakatakot yun.

24:35 - Christian Pecson
  Yan yung ginawa ko sa demo na pinakita ko kay Jaden na may AI voiceover. Nakita mo yun? Eh, Ah, talaga?

24:46 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Yes. Ano yun? End-to-end. Ang dami kasi.

24:50 - Christian Pecson
  Kung ako mag-manual testing. Few days siguro. End-to-end testing. Yung ginawa ko na lang. Pinag gawan ko ng diagram and then pinatest ko sa kanya.

25:05 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Remote control yung ano ka yung ano ka lang. Kapag bago magamit ka ng clothes or any AI or LLM, mabilis din bang malobat yung laptop mo?  Napapansin ko recently ang bilis malobat ng laptop ko. Actually, hindi ako.

25:24 - Christian Pecson
  Naka-laptop niya yan. Pero yung isang ko, yung ginagamit kong laptop, yes.

25:30 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Akala ko nasasira na yung battery mode. Maka-always on charge ka ba?

25:36 - Christian Pecson
  Kapag may tatrabaho. Factor din yan kasi. Dati, ano ko lang siya.

25:45 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Kasi sabi nung ano, sabi nung pinagdilan ko ng laptop ko, sabi niya parang may automatic daw to na saving, ano yung battery saving mode.  kahit na hindi na-alim. kasi yun okay lang. Pero napapansin ko recently, ang delis niya talaga mag-ano. So, pinaka Meron din yung ano eh, kita mo sa iPhone, merong battery health.  Same din yan sa laptop. Kahit na may ano yan. Yung iPhone, meron din auto-stop charging yan.

26:14 - Christian Pecson
  Pero nagda-degrade yung battery health. Kasi part na yun yung design ng battery.

26:20 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Merong degradation talaga yan. Overtime. So, mali pala yung nare-recommend nila. Nare-recommend nila. Yung ano ngayon, ano bang gamit mo ngayon na ano, na laptop?

26:36 - Christian Pecson
  If you don't mind. Um, Acer.

26:40 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Ano, Aspire 7. Ah, okay naman.

26:46 - Christian Pecson
  Okay naman yan. Okay naman siya.

26:50 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Nakakaano ko eh, na sabay-sabay yung ano ko, yung mga AI tools ko. Tapos, sabay-sabay din yung mga tabs ko na naka-open.

27:00 - Christian Pecson
  then kaya naman. Sa ano, sa, wait lang ako, meron ako, pwede yung e-connect. Kasi yung ginagamit ko na, ano, na tool, T3 code tawag doon, maka-combine na lahat doon, pwede ko gamitin.  Tatlo yung ginagamit ko na LLM ngayon, Claude, GPT, at saka Gemini.

27:28 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Ah, Gemini.

27:29 - Christian Pecson
  Ano naman, hindi ko pa na, kasi maganda yung, maganda yung, bagong release last Saturday lang at bagong model, bagong LLM ng Google.  Ganda siya for, ano, for QA. Ginagamit ko ngayon for, ano, ngayon nga, gumagawa, nagtitest siya ngayon. Oo, nagtitest siya ngayon.

27:55 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Pero, ayun. Balikan ko nga yan si Gemini. Kasi dati nung ginagamit ko, parang parang wala siya sa sarili. Siguro nag-update na siya ngayon.  Nag-upgrade na. Yung Nian, yung maganda. Gemini Nian. Magkano?

28:11 - Christian Pecson
  Pero okay. Merong promo naka-2.75 lang. One month. Pero ano yun eh.

28:21 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Parang initial ano pa lang, diba? Initial. Initial lang yun. Mm-mm. Magugulat kasi sa sunog na buwan. Kapag ka nakalimutan mong mag-unsubscribe.  Yes. Mas okay pa din yung ano. Cloud at GPT. Mm-mm. Totoo. Pero ang ano ko lang, ang nagustuhan ko lang sa Google, parang nung one time, na-champohan ko lang, nag-offer siya ng increase ng storage ko.  Kasi diba 15 gig lang ang free nila. For one year, na-double siya to 30 gig.

28:58 - Christian Pecson
  Parang ang pinigil lang sa akin is for

29:00 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  or 300. Nag-upgrade na ako. Sulit na yan. Sulit na yan.

29:09 - Christian Pecson
  Pero yun nga, yung sa ano, dahil sa lalam ngayon, mas maano, mas nakafok.

29:17 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Dami kasi tayong workflows nag-update eh. Especially ngayon. Ano, please, nag-ano na kasi sa akin si boss eh. Medyo madami yung chats niya sa akin ngayon.  Pero meron sa pangang clarification regarding sa ano natin. Okay naman. Wala na akong blocker.

29:41 - Christian Pecson
  Clear na ako.

29:43 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Okay. Tapos sinend ko na rin yung ano, yung visual reference natin. Actually, bago ako nag-start talaga sa pag-ano, sa paggawa nitong pre-call landing page, in-analyze ko muna ng maigi yung flow kasi ang hirap na mag-start.  mag-start ka kagad sa landing page. Hindi ko pa naintindihan ng maigi yung flow mismo. So, ayun. Ito yung inyo.  Kaya, ayun. Chat ka lang ha.

30:18 - Christian Pecson
  May, ano pa, may clarification. May times lang na-delay ako kapag ka gano'n.

30:25 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Busy ako kay boss. Pero mag-review tayo naman ako as one as possible. Sige. Thank you, Nicole.

30:34 - Christian Pecson
  Thank you, Chris. Chat-chat lang ha, if may concern ka.

30:37 - FXP - Nicole Holandes (fxpnicoleholandes@gmail.com)
  Thank you. Sigean, bye. Bye-bye.
