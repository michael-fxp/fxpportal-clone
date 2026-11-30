# Portal Updates and Solid Timeline - November 23

VIEW RECORDING:

## Meeting Purpose

Finalize portal requirements, user experience, and launch timeline.

## Key Takeaways

- Closer Workflow: A pre-call form will auto-fill player data, and closers will use checkboxes to generate a personalized acceptance letter instantly. This frees closers to focus on the player, not data entry.
- Player Experience: The portal must feel premium and create urgency. Key features include a "locked journey" preview, a personalized opportunity bank, and a window countdown timer to drive immediate action.
- CV & Video Process: The portal will generate a V1 CV from form data. After a player uploads a YouTube link (required to prevent link expiration), the system will create and save an updated V2 CV with the video embedded.
- Launch Timeline: The portal must be usable by Dec 21 to onboard all players before the holidays. "Nice-to-have" features can be added in January.

## Topics

### Portal Vision & Design

- The portal must be mobile-first and have a "premium feel" to drive player engagement.
- Christian's mobile mockup was reviewed, with feedback on:
  - Player Card: Too large; it consumes >50% of screen space, hiding critical info.
  - Color Palette: The current color does not convey a premium feel.
- Christian will research and share premium design references for feedback.

### Closer Workflow & Acceptance Letter

- Problem: Manual data entry during calls is inefficient and error-prone.
- Solution: A pre-call form will auto-fill player data (name, email, WhatsApp, country) into the portal.
- Acceptance Letter Generation:
  - Closers use checkboxes (e.g., "struggles," "goals") to instantly generate a personalized letter.
  - Rationale: This enables closers to focus on the player, not typing.
- Letter Content:
  - Payment Details: Embedded directly in the letter, not a separate page.
    - Currency selection → triggers Airwallex API for live conversion.
    - Currency selection → pulls correct bank details from a pre-configured list.
  - Player Situation: Specific to the player's identified problems and solutions.
  - Target Leagues: General country lists to avoid legally binding commitments.
- Upsell Logic:
  - Verbal 1-Window Commit: Letter prompts an upsell to the 2-window program.
  - Verbal 2-Window Commit: Letter shows only the 2-window option.

### Player Onboarding & Urgency

- Goal: Use psychology to drive immediate onboarding and payment.
- Pre-Payment Features (FOMO Drivers):
  - Locked Journey: Shows future steps as "locked" to create anticipation.
  - Opportunity Bank: Displays recent, personalized opportunities based on form data.
    - "Request Opportunity" button → prompts onboarding completion.
  - Window Countdown: A banner with a timer for the next transfer window.
    - Rationale: Creates urgency without manual effort.
- Post-Payment Onboarding Deadline:
  - Problem: Players often delay onboarding after payment.
  - Solution: A countdown timer for the agreed-upon onboarding date.
  - Expiration Logic:
    - 1st Expiration: Onboarding access is locked. A "Request to Reopen" button grants a 24-hour extension at the same price.
    - 2nd Expiration: Access remains locked. Reopening requires a manual request, pinging the closer and Jayden to create a direct conversation.

### CV & Video Management

- CV Generation:
  - V1: Generated from form data immediately.
  - V2: Generated after player uploads a YouTube link (required to prevent link expiration). This V2 CV, with the video embedded, overrides V1 as the official record.
- Video Upload Tutorial:
  - A mandatory, click-through tutorial will guide players on video requirements (e.g., clip labeling).
  - Rationale: Enforces quality standards and reduces post-upload editing work.
- Contact Info on CVs:
  - Player contact details will be removed from partner-facing CVs.
  - Rationale: Prevents partners from bypassing FXP and contacting players directly.
  - Solution: Replace with a general FXP contact email.

### Technical & Administrative

- Email Automation:
  - Onboarding emails will be sent from onboarding@fxpperform.com.
  - Rationale: Avoids issues with Gmail's upcoming policy changes on third-party senders.
  - Action: Christian will configure automation via Hostinger; Jayden will create the email address.
- Program & Pricing Management:
  - An admin panel will allow Jayden to add/edit programs and assign them to closers.
  - Rationale: Provides flexibility without requiring developer changes.
  - Priority: "Nice-to-have" for launch; can be added in January.
- Terms of Service (TOS):
  - The TOS will be a link within the player agreement, not a full-screen pop-up.
  - Rationale: A full-screen pop-up feels aggressive and untrustworthy.
- GoHighLevel (GHL) Integration:
  - The portal will update the GHL pipeline to track player progress from lead to onboarding.
  - Rationale: Enables full-funnel attribution and performance analysis.
- Stress Testing:
  - Christian will run an automated test simulating 100-150 concurrent players to ensure stability.

## Next Steps

- Christian:
  - Research and share premium design references.
  - Configure email automation via Hostinger.
  - Implement the mandatory video upload tutorial.
  - Run the automated stress test.
- Jayden:
  - Create the onboarding@fxpperform.com email address.
  - Compile the opportunity bank and player results for the pre-payment section.
  - Finalize content for the acceptance letter's variable sections.
- Nicole:
  - Finalize the pre-call form to capture data for portal autofill.
- All:
  - Ensure the portal is usable by Dec 21 for player onboarding.

---

## Full Transcript

Portal Updates and Solid Timeline - November 23
VIEW RECORDING - 52 mins (No highlights): 

---

0:00 - Fut x Perform
  Yeah, perfect. Okay. So you can let me know once you can see my screen. Yep. Yeah, perfect. Okay.

0:16 - Christian Pecson
  So the reason why we have all of us here is because some of it is going to sort of overlap in terms of what we're doing.

0:25 - Fut x Perform
  So, Nicole, for example, the pre-call form that we're sort of working on at the moment, some of that is going to jump into sort of what we're doing at the moment.  Okay. Now, Christian, what I was saying to Lore just before was essentially two things that we need to verify that from the video in itself, I couldn't verify yet outside of the functionality of the portal, which I mean, which we'll be working on, that's no problem, is one, making sure that mobile it's...  It's really strong, right? Because a lot of, particularly players, and particularly once they've finished, you know, they might do computer for the proper onboarding to do the CV and the video and that sort of stuff, but we need to make sure that the mobile side of things is easy to navigate and looks good as well, right?  The other thing is having the full premium feel. I think this is really important in terms of the goal of the portal, yes, is to make everything easier admin-wise and workflows and whatnot.  But it needs to feel premium as well, right? So part of it was, and let me have a look, I don't see me hearing you.  Some of it is when they're first joining in, the way in which we present it, and where some of this will be feedback that is not a technical feedback, it's more the design-wise feedback.  So there's a couple of different things in it as well, okay? Okay. Now, I was also having a look.  Okay. Thank For example, in the video that you sent, you were showing what the closer would fill in, correct, on the call, right?  I was just thinking, from a closer perspective, it's very difficult to be on the call speaking to someone and then filling out all the information that you had in there and typing it all out and whatnot, right?  So the reason I say this is because, Nicole, for example, if we're going to go the route of they're going to fill out something after the application form but before the call, e.g.  what we're working on at the moment, if that's the case, I then want that to tie into the portal, ideally.  And so we can actually pre-fill what they have. So for example, all the closer needs to do is put in a player name, first name, last name, whatever it is, and they can select the actual player available.  That way it auto selects already. You know, the name, the email, the WhatsApp, country, the passport, everything, right? Which makes it a lot easier in terms of midlines for a close on the call, right?  The other thing was, and I'll come back to this one, hang on, the notes, but the other thing was, this one here, this is sort of the second part of it, is once we've had what we can audit fields, I then want to have things where, instead of typing it all out, that it's actually like a checkbox, so to speak.  Does that make sense? So, for example, it would have different fields.

3:39 - Christian Pecson
  So you might say, you know, what are the goals, you might have to target read, and the way that it pieces it together should be different, right?  So even when we talk about, you know, what are you struggling with, right?

3:49 - Fut x Perform
  We would put the struggles as like a tick box, right? What it would actually generate is not just a list of struggles, or not just a selling thing of how we are.  But you can see something like here, work examples. So based on the inputs, it's AT, their academy, their goal is to get this, whatever it is, then putting it all together in a way that, on the acceptance level, sounds natural, sounds like problem-identified solution given, but all in a way where it can be instant, right?  It enables the closer to focus on the player and not have to worry about filling it in. The other thing is making a typo, right?  The other thing is, you know, not going into as much depth as it needs to. All these things we want to try and avoid, if that makes sense.  Okay, so to give you context of what this one is for, that's the context of it. Does that make sense?

4:49 - Christian Pecson
  Yeah, so a question. Going back into the mobile view, actually, I've worked on it on the weekend. So regarding with the premium feel, is that okay if I show you something?  Yeah, yeah, go for it. Yeah, so yeah, over here.

5:16 - Fut x Perform
  So regarding with the mobile view, would you okay with, this is taken on the, yeah, a bit on the smaller side of iPhone.  This is an iPhone 11 screen.

5:32 - Christian Pecson
  So what do you think about having this kind of feel for the player portal? On what screen would this be on?  This is the, this is what they see after they, they're already onboarded. This is after onboarding.

6:02 - Fut x Perform
  It shows the progress here.

6:13 - Christian Pecson
  There are still missing pieces in here that I still need to clean up, but the idea is... I have another long one here.  So the idea is to... Sorry, I can say it like that. can say it like that.

6:45 - Fut x Perform
  So the idea is basically there's a summary and then it shows the detailed view and then the next steps.  Okay. I don't mind that, okay? I think there would be a few things that I would probably give, right?  So on this sort of mock-up, the player card, okay, I don't mind the idea. It's massive in proportion to what the screen would show.  It's going to take up more than half a screen just with their player image and name, right? So what's actually as a next step isn't there.

7:33 - Christian Pecson
  The other thing of, quote-unquote, feeling premium, I think, is also to do with the colors. Like, the color that's used in there isn't a premium-feeling color.

7:43 - Fut x Perform
  Your premium-feeling colors are usually really dark colors. I think this is where we need to have a little bit more research of the feel of the premium side of things.  The actual thing of your journey and that sort of stuff, I think that's good information, 100%. But it would just be how can we piece it together so that it feels like a different level, if that makes sense.
  ACTION ITEM: Send premium design refs to Christian - WATCH: https://fathom.video/calls/909134325?timestamp=494.9999  Yeah, I think it's got what we needed to have. We just need to find a way that we can piece it together a little bit nicer.  Okay. What I could do is I could gather some references for the premium field and I can send it to you later and ask for feedback.

8:38 - Christian Pecson
  Perfect. Yeah, that's good. All right. Let me jump.

8:44 - Fut x Perform
  I'm going to jump over you at the moment. Okay. Yeah, I think that the premium field, once we have the functionality of it, it's usually an easier thing.  Because the design issue, so to speak, it's not a technical issue, which usually is bit easier. Now, in here, as I mentioned, there's the closer form, the registration, also the price.  Does that make sense in terms of what I was explaining to you there? So for example, at the moment, we've only got two different offers, but different closers, have the different offer, right?  That is probably going to change going forward, but for the meantime, it hasn't. What I want is that, for example, if we have one closer offering this offer and another closer offering a separate offer, that they can only see what they're offering, if that makes sense.  Okay. But have it in a way where it's pre-selected in terms of the numbers, right? So that they don't have to manually.  Particularly if a player is going on a full or a split, have it so that it autofills, right? Only when they select custom do we actually need them to type in the numbers.  But when they select custom, they then need to have a little bit of like a schedule. And the thing is, it would then go to myself for approval if it's on a custom.  So it wouldn't just automatically grant them access, if that makes sense. A question, Jaden.

10:30 - Christian Pecson
  So for the price, are we the one or are the admins or will it be you setting the price that will be selected by the posters?  Correct, correct.

10:43 - Fut x Perform
  So the vision that I have for Christian is, for example, at the moment, we're pushing one program and two different options.  It's one window, two windows, right? But we then have plans now of we want to introduce a bigger program.  so everybody. And I'm sure that come six months or 12 months, there's going to be another... So I want it to be something where it's not just fixed in the actual coding, that these are your only two options.  So my proposal here was, can we have something on our side of my login or whatever it is, where we can simply add in a new option.  So it might be like adding a new program and you can import the options and the prices and assign it to whatever closer it is.  But that way it's easy for us to, if we say, for example, you know what, we're going to stop offering one program.  It's just easy to delete it and it removes it from everyone instead of being embedded into the coding as that only option.  It's a lot more complex to remove. Does that make sense? Yeah, it does. Yeah.

11:46 - Christian Pecson
  And we can, yeah, we could definitely do it. But a question for that is, do we need it before, do we need it in this launch or...

12:01 - Fut x Perform
  I wouldn't say it's, if you have it for a week or two weeks without it, it's not do or die.  That's definitely not really a thing. But I would say in terms of how long it should take to set up versus the ease, I don't think, and correct me if I'm wrong, but I wouldn't presume that it would take too long to set something like that up.  Right, yeah, don't think too long. So I don't mind if it was a thing of, like, I guess, for example, Christian, and I guess that's why we have more here as well.  My thing to you would be, what are all the things that we need to make this portable, sorry, make this portal usable, right, and at a good standard for players to use, right?  When we have that, I'm happy to push the portal right. If it still means there's still elements that are, you know, nice to have, e.g.  this one is what we call a nice to It's not essential, but it's nice to have. I don't care if that's a week later or two weeks later, whatever it is, but in terms of being viable, selecting the options to save the closes, having to manually refill everything, I would say that's an essential, because you can imagine if they're doing that for a new number of players and they're on the call, that's a little bit of an issue.  Okay, so I don't mind if it's a couple of weeks after we go live. That's okay, provided that it's something that's not massive in terms of what we're doing.  Okay, the same thing of like the invoicing, right? I have things about, you know, asking a VAT question and that sort of stuff.  If we can do it before it goes live, great. If we're one or two weeks off it, doesn't matter.  It's not, not available, right? The acceptance that there's a big part of all of it, so we need to...  Nail it. I'm just trying to have a look here as well. Yes, the other thing, yeah, is in your form, Nicole, we would essentially have the system be able to contextualise where they're at, right, be it from their clubs, be it from wherever it is, to actually put in part of their acceptance letter.  So it would talk to them about their situation more specifically, if that makes sense. Yeah, perfect. Now, the other side of it, and this was sort of another idea, I think we would probably hold this off for now, was having a draft letter on the actual Fathom recording, but I'm not keen on it, because I'd like the letter to go out automatically whilst they're still on the call.  So for now, we're going to leave that, okay? Now, for the price set up, Christian, this is, I've got the instructions for you here.  other side, I It's And And, probably I'm in terms of what to read and all that sort of stuff.  This is the VAT things. I think the other thing was the emails. That was, I think, particularly the first email, that's what they're going to see first, right?  We need that to be solid. We need that to be really strong. Now, regarding the actual onboarding email, I'm trying to think, is it best, and I'm open to the discussion for me, but from what email do we think the onboarding email should be sent from?  I'll have Nicole and John jump in here. Because there's a few options. You can either have it from the general email that we've got.  You can have it from my personal email, or...

16:00 - John Christoper
  We can set up the closers with an email that comes from their name. Based on my experience previously, some of the clients that I've worked with in the same industry, especially before, we always use a domain email for all onboardings.  It will all be at futxperform.com.

16:31 - Fut x Perform
  My thing is, is it our general, you know, it's a support or it's in a contacts email, it's a Jaden email or it's a closed email.

16:40 - John Christoper
  Or it might be something where it's like an onboarding email. That's my question.

16:45 - Fut x Perform
  I think for me, it would be best if it's an onboarding. Like, I mean, we can have like a separate, like welcome email, which would come from you and then the onboarding email should be separate.

17:00 - John Christoper
  Okay, Nicole, what do you think?

17:03 - FXP - Nicole Holandes
  Yes, I agree that we shouldn't have a dedicated email for the onboarding because I remember on our last meeting, were talking about personalization of their experience.  If they're new leads or weren't returning them, it's much better to have your personal email, Jayden, at Fut x Perform, but for this one, we're already onboarding them through our portal.  And if we are using a company or an onboarding email, it sort of gives, like, we're a big corporation or a big company.  So, for example, would you have onboarding at futxperform.com?

17:51 - Fut x Perform
  Yes, boss. Or, yeah, onboarding at futxperform.com.

17:56 - FXP - Nicole Holandes
  That's much better. We can nail, we can nail what that word is today.

17:59 - Fut x Perform
  We That's fine. The only, I was just doing research yesterday, the only hesitation that I have there, not hesitation, is for example, our emails at the moment are with hosting, I don't know how to say, but they're with them.  I read that as of January this year, I mean, that Gmail is discontinuing being able to use a third party address as a send from, so for example, if we get an inbox in Hostinger that's onboarding, come January, Google is going to disable being able to send it from there.  So my only thing is if we do that, then we need to have the email and automation set up with Hostinger, not Gmail.
  ACTION ITEM: Set up onboarding@futxperform.com w/ Hostinger; route onboarding email; BCC Jayden - WATCH: https://fathom.video/calls/909134325?timestamp=1129.9999  Does that make sense? Yeah. Now, yeah, now we can have, like, for example, one thing that I would like to do is every time that the...  Onboarding email is generated, I would like to decopied my personal email and personal Facebook on everyone so I can see what's going out.  As a blind copy, that's fine. But if we do that, needs to be, Christian, just for you, it would need to be tied to the hosting jar email and the automation that way.  Does that make sense? Yeah, it does. Yeah, we could definitely do that on the developer side or on the technical side.  Yeah, we could, yeah, we could switch to use the hosting or email. Perfect. Yeah, I mean, that's not too difficult to set up the email.  I can set that up. That's okay. Now, let me, so that would be the acceptance letter going out, right?  Once the acceptance letter goes out, What's the flow from that? on, we might have the acceptance flow and then we've got the, okay, the next email that they would receive is the your ring, correct?

20:10 - Christian Pecson
  I have a question on the acceptance letter, if you don't mind. So since we are switching to tick boxes on the onboarding form, will the acceptance letter be based on those tick boxes and then the portal will puzzle those selections and build the acceptance letter.

20:41 - Fut x Perform
  Is that the intent here? So the way that I see, because even when I had a look at, this brings me back to what I was going to mention to you before, the setup that I saw that you had was payment details inside the portal, is that correct?
  ACTION ITEM: Build acceptance letter PDF: variable paragraphs, Airwallex rates, currency bank details, TOS link + checkbox + audit log - WATCH: https://fathom.video/calls/909134325?timestamp=1258.9999  having much Bye! Right. Right. What I'm actually thinking is to have a proper acceptance letter, to have the details in the acceptance letter.  So what I actually envision for an acceptance letter is that there are elements of it that are preset, but there are various elements of it that are variable elements.  Right. And so what I mean by that is, for example, based on what checkboxes get ticked, that drafts the paragraph of a player situation in that.  Right. The other thing which I noted was, for example, the payment thing, if we're using the acceptance letter, we should put the payment details inside of the letter.  Right. So having a thing where in the, the form that the closer fills out, where they go and pre-select a currency, for example.  Right. When they select, okay, it's going to be for this amount and it's going to be at this currency.  We need to have it set up so that. Let's So, That exact currency then pulls Airwallex's live conversion API, you determine your exact amount, right?  But it also, based on whatever currency is selected, it goes and pulls the bank details, which I sent over.  I don't know if it's this one, or if it's in the one-way, hang on, bank details, it's my game, putting it on supplements.  Ah, this one. So I've included, based on all the currencies that we can accept it in, we will then have, what I essentially want, is that when a closer selects it, it's then going to pull the details.  So that, for example, if we have someone who's going to pay in euros, it's then going to go and pull our euro details.  In the letter, it's very clear, here are our details, this is the exact amount it's all of that. You see how it's all variable based on what's selected.  Does that make sense?

23:01 - FXP - Nicole Holandes
  yeah yeah that makes sense thanks yeah do you have any questions or objections or things to consider as i said this is my frame of thinking doesn't mean that i thought of everything so if someone's got something that they're adding more than happy to hear it um boss i just have a question so it's um related to the pre-call page form and then the acceptance letter as well because um yeah um because we need to add sort of like this is your level at the moment and um on our plan with the onboarding we wanted to have a section there where we um where we back their reference and then um we challenge the country that they wanted sort of like that um and then on our list or of dependencies  on the onboarding blueprint.

24:03 - Fut x Perform
  There's a portion there under player report that says target league and quota rules. So what will be the basis of that?  Is it similar to our lead magnet where we push them to Europe?

24:19 - FXP - Nicole Holandes
  Or are we going to use the lead matrix that we have months ago? Oh wait, let me pull up the lead matrix that I have.

24:32 - Fut x Perform
  Yeah, let me come back to you. I'm just going to switch off my camera just because my Wi-Fi I think is in and out of here.  But yeah, Fiona, I sort of get what you're saying. I think I need to see it. Just one boss.

24:51 - FXP - Nicole Holandes
  Because we were planning to use this for our closers before, but we sort of set it aside that time.

24:58 - Fut x Perform
  It seems cool. It I think this is what I was having to think about today, I think I saw something in the letter that made me think about this as well, right, is the acceptance letter in a way is, not in a way it is, it's sort of on top of your term and conditions, it's a legally binding thing, right, it gives them a legal, okay, this is what I'm going to hold for X Perform 2.  So the risk that you run in doing the specifics like this is that if something turns out where, you know, for example, we might say a player is at this level based on their CV, right, the closer's call is about, you know, okay, the player's got a good CV, but he doesn't have enough video, so he's made a promise he's going to go and get video.  If he doesn't come through with the video, then it's very hard to push to where it was originally promised.  Now that's, that's one example of it. There are other examples where sometimes things just happen. And I'm going It just doesn't work out or a player is not at that level, whatever it is, the thing that I would say is how, what we want to find is how general, in quotation marks, can we be whilst being as specific as we can be and they're directly contradicting.  But what I mean is how can we do it so that we explain in depth or specifically, this is your issue and this is what you need to do, or this is what we would do for you to fix your issue.  So are some general countries that we would lean towards. That makes sense. So you make the identifying and the solution of the problem very specific, then the countries you leave a little bit more open-ended.  So that it's not so binding towards specific league, for example. So it's kind of similar to our lead magnet where we have a general list of countries that we prefer and then we have a section there that...

26:58 - FXP - Nicole Holandes
  Yeah. Yeah. Yeah. Yeah, so even, and I don't remember...

27:07 - Fut x Perform
  Because with our feed magnet, if they have a video, what passport they're holding, so let's say they have an Asian passport but they wanted to go to Europe, so we added a section there that that's possible but you're going to have, you're going to struggle because of your passport limitation or something like that.  So it would be something like that for sure, yeah. Yeah, and perhaps you can also add in the acceptance letter that this will, this can be where you are, your level, depending on your cooperation as well, because some of them they're not responding based on our experience on this, or they're not responding to our request for a better footage or, you know, certain things like that.  I think it's very specific. I'm trying to think. I would say, maybe not, maybe not on an acceptance letter, but on saying that, one of the ideas that I have is, for example, if we were to do something like that, I would actually use it as a way to upsell what we're doing, right?  So, naturally, we want to push, and I'm also trying to think of the way that we would do is, if, and Christian, I don't have a solid plan around this, I'm just speaking openly at the moment, but if they were on the call, and a player verbally commits to a two-window, right, I want to have the agreement go out, so it's only the two-window being shown, right?  So, it only gives them that option, okay? However, what I'm thinking is, if they're in a spot where they're not sure yet, or they verbally commit, or they're towards a one-window, I want to use the...  That agreement and acceptance letter as a way to prompt them to the two window. So a little bit similar to what you were just saying, Nicole, but what I'd actually use it to is, instead of doing it based on your commitment, is when we present a one window and two window option, maybe we give a small graph or a timeline of this is the goal of the first move, this is the goal of the second move.  I want to sort of preempt or prompt them to realize in front of them on a document that the two window is also better.  Does that make sense? So this is, you know, and we might say, and this might mean it's another layer of a thing that, you know, in the tick boxes that I gave Christian, the one that I recently sent, it was like, what do you want to achieve in this first move, whatever it is, right?  We might then have something that says when you achieve this and you do well, this is what you then need to do, whether it's get a professional contract or get a transfer month or whatever it is.  go. Corey. Bye. Bye. And we can sort of tie that into being like the second both so that you're selling the two-window even if they've verbally gone for one-window.  Does that make sense? But if they give the commitment to the two-window, I only want to show them the two-window.

30:19 - FXP - Nicole Holandes
  Actually, boss, you already have a sample like that before. But I'm looking for it since yesterday.

30:28 - Fut x Perform
  But it seems that you've already moved all your artifacts on the team account.

30:36 - FXP - Nicole Holandes
  Yeah, can see some of the artifacts.

30:40 - John Christoper
  You created that before, sort of like a graph.

30:43 - Fut x Perform
  If you choose the one window, this is where you're going to be.
  ACTION ITEM: Send 1- vs 2-window graph sample to Jayden - WATCH: https://fathom.video/calls/909134325?timestamp=1845.9999

30:47 - FXP - Nicole Holandes
  then if you choose the double window, your level will go up. Correct. And so that would be the idea behind that, I would say.

30:56 - Fut x Perform
  Regarding with that document, could you send me?

31:04 - Christian Pecson
  Yeah, boss, I cannot access it anymore. I cannot view it on my end.

31:09 - FXP - Nicole Holandes
  It's okay. It's just a design.

31:12 - Fut x Perform
  It's not a hard thing to put together. I can put that together shortly. That's fine. Sorry, that was just a vision of it.  Going off on a tangent. That one we will sort. Okay. Let me just jump back over to here. Try and keep this going quickly.  Okay. So we've got the acceptance of the PDF. We've got the things in there. Okay. Yeah. So the other thing of the feeling cranium and lawful context, the reason why we were giving in the thing of having this demo account is the thing then comes is how much can we show before they join?
  ACTION ITEM: Create and share opportunity bank (last 60–90 days) w/ team - WATCH: https://fathom.video/calls/909134325?timestamp=1908.9999  Right. Right. With that. So... wants to achieve two things is one that prompts them to want to join but two if they're in that thing of should I join should I not join and they're on the fence it's going to tip them over okay and so there's a few things that I then added in is one having like a locked journey so showing them sort of what's to come but then showing that those steps are sort of locked okay um now I had this one I'm not set on I'm open to suggestions as well but I had one thing where it was like a draft CV preview so eg Nicole from the form that they fill in maybe we have a draft CV that gets shown but it can be like blurred out so to speak but the other one and something that I'll be doing ideally today but it'll probably be tomorrow Wednesday is then I'm gonna put together a big opportunity bank of everything that we've had over the last 60 days or 90 days whatever it is right and based on for example what they filled in in your form Nicole and then what auto fills into the acceptance letter it will then show ideally least specific  The vision I have with that is you then show, you know, these are some recent opportunities, whatever it is.  Give them the ability to show them the button to say, you know, request the opportunity. But then when they click it, says you need to complete your onboarders, for example.  All the things of how can we show as much as we want, while still prompting the urgency to onboard.
  ACTION ITEM: Select and provide player results assets to Christian - WATCH: https://fathom.video/calls/909134325?timestamp=1998.9999
  ACTION ITEM: Implement window countdown/urgency banners; update copy post-Jan 1 - WATCH: https://fathom.video/calls/909134325?timestamp=2002.9999  Does that make sense? So that's part of what I'm thinking. The other side of it is adding some results.

33:29 - FXP - Nicole Holandes
  So I'm going to go through and we're going to select different ways. player results as well. Okay.

33:33 - Fut x Perform
  But the other thing that we need to add is a window confirmation slash countdown. Right. We need them to feel that it's urgent.  Right. And so, for example, this was where I said, depending on the period, we would then show them different things.  So if it was, for example, now, and January 1st isn't coming, we would essentially have a countdown of such and such days until January window closes.  Once the January window quote-on-quote closes, which in sort of, and I put it together here, in certain countries that they close, you know, first week or second week of January, there are still a lot of countries, e.g., you know, your Scandinavian countries, your Eastern Europe, those sort of things, that then still have windows.  So the message that we would then give from February 1 would be targeting a little bit of that, but then also mentioning all the countries that have closed their windows since January are already looking at preparing.  So you can see as a little message, and this is probably long, but what we'd want to show them, we would just want it to be like a banner at the top or whatever it is, but the sort of idea that, the takeaway of it is they read it and they go, it creates the urgency for them, instead of us having to drive the urgency ourselves.  Does that make sense? Yeah. So that's why I say, the thing of the portal, yes, the technicalities and all of that is great, but we need it to feel  We also needed to create the urgency for us to make the players want to join okay I think that's the area that we don't have yet because at the moment we're doing all the logics and match x with y and it makes sense great then it's a little bit now of what we need to target the human psychology side of it and that's that's obviously Christian outside of the scope I'm not expecting to do that but that's where I'm coming in and trying to give different prompts because that's as a player how I would think of what would make me want to act as well.
  ACTION ITEM: Produce pre-join welcome video for portal - WATCH: https://fathom.video/calls/909134325?timestamp=2119.9999  Okay yeah um now the other thing would be as I said I would even do a welcome video now they would be able to watch the welcome video before they join right and so the whole goal of it as I said how can we constantly drive them to feel like when they watch a welcome video it's a little bit of FOMO right it's all driving towards that okay um now in regards to the payment setups Christian as I mentioned Revolut we can
  ACTION ITEM: Update payment flow: accept Revolut + bank; remove upfront TOS; add agreement checkbox + audit log - WATCH: https://fathom.video/calls/909134325?timestamp=2149.9999  Bank details as I said how I'd like it done. The terms of service, would like it to remove it solely from your standalone page.  I would like it just solely in the player agreement. It feels very legal if that makes sense. When you give someone a payment document and then they go through the thing and then they can't move.  It's just on their screen. You have to accept this. It makes it feel like you're hiding something. Because it's so in your face that it's like our terms of service are standard terms of service, like every other company has.  It's one of those things if a player makes a payment, they agree to that. That's standard. That's implied. We don't need a full thing that is a big terms of service.  Stuff on your screen. You can't get off the screen until you go through it. Does that make sense? Yes.  So we would just have... On the agreement, small text on the bottom, here's our Terms of Service, type the link to our Terms of Service, whatever that is, and then when they go and submit the payment, right, they just tick a box of I agree to whatever it is, obviously the wording is important, but they just get that tick, so we get for the activity log that we have, we have the activity log of them doing that tick, but it feels in a way that it's natural, it's not like a big class or if that makes sense, okay?  You know, proof of payment, that's fine, the split payment, onboarding, I've done a few things, yeah, okay, now the after payment, this then becomes about giving them sort of proper expectations of what's to come over the next few days, what they can work on right now, what we then need for them, Rey, I had you on here, and I'm sorry, I  I think it's good that you can listen into all of this anyways, but for example, this player inquiries, this was an idea that we had, but a couple of things here is, ideally, the CV that we have, I would like to have the players' highlights video linked in the CV, okay?  But I want to explain to you as to what the vision was, because I went back and forth with Michael Lauderbanks as well.  What essentially we came up with was the best thing to do would be to have the initial CV done, initially, based on everything that they've filled in.
  ACTION ITEM: Enforce YouTube-only highlights; require link; auto-generate CV v2; store in portal - WATCH: https://fathom.video/calls/909134325?timestamp=2312.9999  They get version one CV, okay? Then when the video is done, and they make them upload a YouTube link, specifically must be a YouTube link, law, make sure we note that, so that they're not doing Google Drive links that then go and expire, okay?  But really important, that once they upload... So the link, then it can spit a second version of a CV with the link inside, okay?  That's the version of the CV that I want saved to the portal, the one with the video link. So we can still have it, for example, Law, when we're in the process of, you know, I've got someone's CV, but we're waiting for the video to be done by the editors, right?  Still have the CV on file without the video, right? But as soon as the one with the video is done, have it override the initial one.  So that our record is, it's got the link in there as well. Does that make sense? Yes. And also, boss, our follow-up question.  So once the portal is already live, so they don't have the option anymore to upload their own CV, correct?  Look, I don't mind if they upload their own CV. The thing that I would say is it needs to match our system.  So unless, if we can have a system where it's, it's smart enough to read what's input because... For example, the only caveat to that is some players will have, and I see players send me CVs all the time, and some of them are really bad, right?  Some of them are great, right? But there will be some CVs where it's got decent amounts of info, but things like a date of birth isn't on a CV.  It has like the age, but not a date of birth. They might have, you know, 10 references, which we don't need.  They might have, you know, an about us section that's a whole page long.

40:28 - Aydelore Abaquita (aydeloreabaquitafxp@gmail.com)
  So if we've got a system, which I think we could do, that is smart enough to read it, take out all the points of information that we want to use, and then just say, hey, listen, this is what we've been able to extract, this is what we still need from you.  If we did it in a sense like that, I'm okay with them using their CV, and then they can just fill in, because it's still, like, one, it's easy for them, but two, we're still having a CV in our format the way that we know works.  Does that make sense? Yeah. Okay.

40:56 - Fut x Perform
  So that's sort of my thinking regarding that. I think it is possible. It takes a little bit of work to do.  But I think, yeah, that sort of avoids all the fluff that some CVs are. And the other thing that I wanted to do is, I think this is good as well, is, so Rey, for example, do we have, just going off topic, do we have our CV generator as a lead magnet live yet?  Ah, yeah, we are only on that.

41:29 - Reynold Dagasdas
  Okay, perfect. So what I would do is, for that one, we want to have in the photo that the profile was being prepared by FXP Performs.  This is even in the player details.

41:39 - Fut x Perform
  But what I would say is the CVs that we send out, right? I would like, I'm actually going to go contrary, right?  I actually want, and I'm open to feedback here, but I was thinking as well, I think that I'm going to want us to get rid of the players contacting.  That's you. And the reason being is we want to, for example, with the teams that we're contacting at the moment, let's say in Germany.  We might have their contacts. We don't know them personally. don't quote unquote trust them yet. We might send profiles that they then take matters into their own hands and go around us.  right this isn't so much an an uh an issue now if we go the agency route where we then represent that player in that that's when it comes more of an issue but i just think buying the bullet while we can but have it in a way where they can see everything of the player they can get the interest but they can't bypass us in that way the same reason for example on the videos that we send out it doesn't have the the contact information right so we we might decide

43:00 - FXP - Nicole Holandes
  And I'm just coming back to you, because I know it's got the contact information on player-facing, right? We might make the call that we just get rid of player contact information in general, right?  And have it so that it's our email on the video.

43:17 - Fut x Perform
  Does that make sense? The reason why I say that is this also ties into the branding of what we do, right?  If we can have everything tying back to Fut x Perform, go and, you know, you can tell a player, go and post your video on everything, whatever you want.  But the contact that's going to show on the video is our email still as well, right? Yes, it's got our branding and all that, but how can we have it set?  If we've made the video, it's because the player is ours, right? The only caveat I would make to this law, and this is something that we'd have to think out, is if a player has bought the video solely the video, peep it the way it is.  But I'm just thinking all our players, quote-on-quote. We want to direct to us, if anyone's interested. Does that make sense?  Yeah.

44:08 - Aydelore Abaquita (aydeloreabaquitafxp@gmail.com)
  And about the CV part, I'll just insert. We already had a meeting last week. That was last week. Right, Christian?  We actually talked about that we have to blur out the contact information from the CV. But that was the part where we forward our players to our partners.  So, yeah. Just FYI, me and Christian is already considering it where the partners cannot see the players' contact information unless we manually let them.  Which is okay.

44:47 - Fut x Perform
  But I'm just thinking, I think maybe to do a contact email is maybe the easiest. I was thinking of WhatsApp, but WhatsApp's always hard to track.

44:55 - Aydelore Abaquita (aydeloreabaquitafxp@gmail.com)
  Email's a lot easier in terms of tracking stuff. So, that's...

45:00 - Fut x Perform
  But the easiest way might be doing something like that. That way you don't have to blur anything. But it forces someone to, if they're interested, they have to come and ask for, can you set up this or that or whatever it is.  Okay. Yeah. I think there's a link. Okay. Yes. Now, when we get them to upload their video, we need to have a little bit of a guide, whether it's a tutorial, and it's like a click through tutorial, whether it's a short video, but actually giving them some text of what we expect.  I saw, Christian, for example, the video that you gave, it's well done out, but it doesn't give still a tutorial of this is how you do it.  This is what we need. Some players don't read. And I think have it in a way where we give them a tutorial, don't let them upload anything until they've watched the full tutorial or they've gone through the steps.  Right. Whether it's a short video or whether it's like, um, a short video not video, a flurge. Okay. You  You know when you sign up for a platform and you're creating a profile and it makes you go through the steps first before you get access to it?  Something similar to that. Make them know how to do things properly. Otherwise, this is going to make Law's life and the editor's life a lot easier in terms of, ah, they didn't label the clips or they didn't do this.
  ACTION ITEM: Implement required fields + validation for highlights upload - WATCH: https://fathom.video/calls/909134325?timestamp=2772.9999  If we can force them to understand that, then it's going to make everything afterwards a lot easier.

46:23 - John Christoper
  Yeah, I think you just have to set the fields as a required field for them to fill out. Correct.  Correct. So for example, if they don't label a clip, don't let them submit it.

46:37 - Fut x Perform
  Yeah, we can definitely do that. Yeah. So that's, I think, the driver behind it. Now, this is a question for you.  Okay, no, you can ignore this. That's fine. Nicole, this one was for you in terms of the details that we...
  ACTION ITEM: Configure GHL pipeline A–Z tracking; align w/ portal events - WATCH: https://fathom.video/calls/909134325?timestamp=2820.9999  So we want the updating the Go High Level pipeline as well, ideally. So from A to Z, it can be fully tracked.  This will also help massively when we then try and, what's the word? Attribute. When we try and attribute, okay, what traffic came from ads, came from Instagram, how far did they actually That will help the full tracking thing as well.
  ACTION ITEM: Build automated reminder sequence for acceptance/portal onboarding - WATCH: https://fathom.video/calls/909134325?timestamp=2852.9999  And then the email, I'm presuming we might do this one, still to be decided, but I'll sort this out this week as well.  And then making sure that we have a reminder sequence, not so much reminder sequence in terms of bugging them, but if they, for example, we sent them our portal or our acceptance letter and they haven't joined the portal or whatever it  is prompting them to do that okay so we need to have a reminder sequence so that we don't we're not relying solely on the closer to trace it up but we have an automated system going out as well okay um the other thing was then having um so for example on the call a closer is going to agree with them you're going to onboard by x date whatever x date is okay that is essentially going to be a little bit of uh a countdown now i will preface uh Christian i don't want the whole portal access to expire then okay but i want to get rid of the thing of they can do the onboarding because what i want them to do is have like this have like a request to reopen thing right it would then reopen it and then so i had here ideally 25 minutes later we can automatically do it but where they would have the same price but it would only be 24 hours and maybe have like a countdown or a timer or whatever it is right
  ACTION ITEM: Implement onboarding countdown + 24h reopen w/ closer/Jayden alerts; block auto-reopen after 1 - WATCH: https://fathom.video/calls/909134325?timestamp=2889.9999  But that way, if they miss their date, this is now the psychology of, and they come back and request it, it's going to create a lot of urgency in terms of you need to lock in your spot, essentially.  Okay, if they request it, and it expires, and then they request it again, this is going to have a thing where it's not going to give them an automatic extension, they're going to be forced to speak to someone.  Okay, maybe have it on our Closer platforms, and they get pinged, and myself get pinged, such and such request that this.  Does that make sense?

49:38 - John Christoper
  Yeah. Yeah, perfect.

49:41 - Fut x Perform
  Bank details. These things I need to go through. This is something that I'm going to be working on this week.  Some of these are gold drop-down and stuff I've already done, but I'm going to go through this this week.  And that's everything else. So as I said, this goes through a lot in depth. Sometimes it's easy to walk through it to give a proper explanation of it.
  ACTION ITEM: Run automated stress test simulating 100–150 players pre-launch - WATCH: https://fathom.video/calls/909134325?timestamp=2999.9999  Thank Does that sort of make sense? Does anyone have any questions, anything that they want to add? I just have a question to Christian.

50:10 - FXP - Nicole Holandes
  Before we launch, are we able to, I mean, can we do a stress test? Because at the moment we're testing the portal with just the staff members.  Is it possible that before we launch live, maybe we add 100 test players to it, just so we know that nothing breaks once we onboarded all our players?  Yes, we could definitely do that. What I could do on my side is I could do an automated test, simulating 100 players or 150 players and see what will happen.  Okay, perfect. Perfect.

50:55 - Fut x Perform
  I think that's everything. Did anyone else want to add in anything? Yeah. I have a question. As for the must-have features that you presented, Jayden, I think the second week of December is the target date.  That's fine. That's all good. As I said, if we can have something that's practical and with law that, let's say, by the 21st, for example, a few days before, Christmas, we can have it so that all the players are loaded in.  If the other features are January 1st or January 15th, that's okay. Provided it's usable and ready for us for January, then that's all good.  Would that automatically migrate all of our data once the second week of December basically happens, Christian?

51:56 - John Christoper
  Like, the entire database?

52:00 - Christian Pecson
  Our call is about to end.

52:01 - Fut x Perform
  If we want to click a new call, it will be a few minutes. Yeah, so answering that question, John, yes.  It will pull all of our data from JHL into the portal.