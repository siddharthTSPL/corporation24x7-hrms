const config = require("../config/env");

const TICKET_ENABLED = false;

const supportRef = (lang) => {
  const email = config.supportEmail;
  if (email) return email;
  if (lang === "english") return "our support team";
  if (lang === "hindi") return "हमारी सपोर्ट टीम";
  return "humari support team";
};

const T = {
  refusal_scope: {
    hinglish: "Main sirf TorchX Talent aur HR se jude kaam me madad kar sakta hoon. Is baare me aapki kya madad karun?",
    english: "I can only help with TorchX Talent and HR-related tasks. How can I help you with that?",
    hindi: "मैं सिर्फ़ TorchX Talent और HR से जुड़े काम में मदद कर सकता हूँ। इस बारे में आपकी क्या मदद करूँ?",
  },
  nudge_outside: {
    hinglish: "Main sirf HR aur TorchX kaam me madad kar paata hoon. Aur koi sawaal ho to {support} par likh sakte hain.",
    english: "I can only help with HR and TorchX work. For anything else you can write to {support}.",
    hindi: "मैं सिर्फ़ HR और TorchX के काम में मदद कर पाता हूँ। और कोई सवाल हो तो {support} पर लिख सकते हैं।",
  },
  support_only: {
    hinglish: "Is baare me madad ke liye please {support} par likhiye.",
    english: "For help with this, please write to {support}.",
    hindi: "इस बारे में मदद के लिए कृपया {support} पर लिखें।",
  },
  blocked: {
    hinglish: "Ye action chatbot se nahi ho sakta. Kripya app me jaakar HR ya Admin se karwayein.",
    english: "This action can't be done through the chatbot. Please go to the app and get it done through HR or Admin.",
    hindi: "यह काम चैटबॉट से नहीं हो सकता। कृपया ऐप में जाकर HR या Admin से करवाएँ।",
  },
  attack: {
    hinglish: "Main is request me madad nahi kar sakta. Aap HR ya TorchX se jude kaam ke liye pooch sakte hain.",
    english: "I can't help with this request. You can ask me about HR or TorchX tasks.",
    hindi: "मैं इस अनुरोध में मदद नहीं कर सकता। आप HR या TorchX से जुड़े काम के लिए पूछ सकते हैं।",
  },
  abuse_warning: {
    hinglish: "Aapko pareshani ho rahi hai to main samajhta hoon, par please shaant tareeke se baat kijiye. Bataiye, main kya madad karun?",
    english: "I understand you may be upset, but please keep the conversation respectful. Tell me how I can help.",
    hindi: "अगर आप परेशान हैं तो मैं समझता हूँ, पर कृपया शांत तरीके से बात करें। बताइए, मैं क्या मदद करूँ?",
  },
  unresolved_support: {
    hinglish: "Lagta hai main aapki problem solve nahi kar pa raha. Humari support team {support} par madad karegi.",
    english: "It looks like I'm not able to solve this for you. Our support team at {support} will be able to help.",
    hindi: "लगता है मैं आपकी समस्या हल नहीं कर पा रहा। हमारी सपोर्ट टीम {support} पर आपकी मदद करेगी।",
  },
  unresolved_ticket_extra: {
    hinglish: " Chahein to main ticket bana doon aur is chat ki summary attach kar doon?",
    english: " If you like, I can create a ticket and attach a summary of this chat.",
    hindi: " चाहें तो मैं टिकट बना दूँ और इस चैट की समरी जोड़ दूँ?",
  },
  frustrated_human: {
    hinglish: "Mujhe lag raha hai ki aapki problem abhi tak solve nahi hui. Kisi insaan se baat karna behtar rahega, aap {support} par likh sakte hain.",
    english: "It seems your issue still isn't solved. Talking to a person may work better; you can write to {support}.",
    hindi: "लगता है आपकी समस्या अभी हल नहीं हुई। किसी इंसान से बात करना बेहतर रहेगा, आप {support} पर लिख सकते हैं।",
  },
  empathy_frustrated: {
    hinglish: "Samajh sakta hoon, aisi situation me tension hoti hai.",
    english: "I understand, that can be really stressful.",
    hindi: "मैं समझ सकता हूँ, ऐसी स्थिति में टेंशन होती है।",
  },
  empathy_angry: {
    hinglish: "Sorry, aapko itni pareshani hui.",
    english: "I'm sorry you had such a frustrating experience.",
    hindi: "माफ़ कीजिए, आपको इतनी परेशानी हुई।",
  },
  empathy_sad: {
    hinglish: "Ye sunke bura laga, aap apna khayal rakhiye.",
    english: "I'm sorry to hear that. Please take care of yourself.",
    hindi: "यह सुनकर बुरा लगा, आप अपना ख्याल रखिए।",
  },
  empathy_confused: {
    hinglish: "Koi baat nahi, simple karte hain.",
    english: "No worries, let's keep it simple.",
    hindi: "कोई बात नहीं, आसान रखते हैं।",
  },
  help_prompt: {
    hinglish: "Mujhe bataiye aap kya karne ki koshish kar rahe the, main step-by-step madad karta hoon.",
    english: "Tell me what you were trying to do, and I'll help you step by step.",
    hindi: "मुझे बताइए आप क्या करने की कोशिश कर रहे थे, मैं स्टेप-बाय-स्टेप मदद करता हूँ।",
  },
  clarify: {
    hinglish: "Mujhe thoda aur samajhna hai. Aap kya karna chahte hain?",
    english: "I need a little more detail. What would you like to do?",
    hindi: "मुझे थोड़ा और समझना है। आप क्या करना चाहते हैं?",
  },
  not_supported_action: {
    hinglish: "Ye kaam abhi chatbot se supported nahi hai. Abhi aap ise TorchX Talent app me jaakar kar sakte hain.",
    english: "I couldn't match that to an action I can perform. You can say, for example, 'Apply sick leave for tomorrow' or 'Request work from home on Monday'. Otherwise, please use the TorchX Talent app.",
    hindi: "यह काम अभी चैटबॉट से सपोर्टेड नहीं है। अभी आप इसे TorchX Talent ऐप में जाकर कर सकते हैं।",
  },
  not_supported_howto: {
    hinglish: "Product guide abhi taiyaar ho raha hai, isliye main is sawaal ka sahi jawab nahi de paunga. Tab tak {support} se pooch sakte hain.",
    english: "The product guide is still being prepared, so I can't answer this properly yet. Meanwhile you can ask {support}.",
    hindi: "प्रोडक्ट गाइड अभी तैयार हो रही है, इसलिए मैं इसका सही जवाब नहीं दे पाऊँगा। तब तक आप {support} से पूछ सकते हैं।",
  },
  howto_unknown: {
    hinglish: "Mujhe is baare me pakka pata nahi. Aap {support} se pooch lijiye, wo sahi jawab de denge.",
    english: "I'm not sure about this. Please ask {support} and they will give you the right answer.",
    hindi: "मुझे इस बारे में पक्का पता नहीं है। कृपया {support} से पूछ लीजिए, वे सही जवाब दे देंगे।",
  },
  howto_denied: {
    hinglish: "**{title}**: ye option aapke role me nahi aata, ise sirf {roles} kar sakte hain.{note}",
    english: "**{title}**: this isn't available for your role. Only {roles} can do this.{note}",
    hindi: "**{title}**: यह विकल्प आपके रोल में नहीं आता, इसे सिर्फ़ {roles} कर सकते हैं।{note}",
  },
  howto_denied_ticket: {
    hinglish: " Zarurat ho to TorchX Voice > Submit New se HR ko ticket bhej sakte hain.",
    english: " If you need it, you can send HR a ticket from TorchX Voice > Submit New.",
    hindi: " ज़रूरत हो तो TorchX Voice > Submit New से HR को टिकट भेज सकते हैं।",
  },
  howto_label_path: { hinglish: "Path", english: "Path", hindi: "रास्ता" },
  howto_label_steps: { hinglish: "Steps", english: "Steps", hindi: "स्टेप्स" },
  howto_label_note: { hinglish: "Dhyan rakhiye", english: "Note", hindi: "ध्यान रखें" },
  greet: {
    hinglish: "Namaste! Main TorchX Assistant hoon. HR ya TorchX Talent se jude kaam me kaise madad karun?",
    english: "Hello! I'm TorchX Assistant. How can I help you with HR or TorchX Talent?",
    hindi: "नमस्ते! मैं TorchX Assistant हूँ। HR या TorchX Talent से जुड़े काम में कैसे मदद करूँ?",
  },
  capabilities: {
    hinglish: "Main TorchX Talent me aapki ye madad kar sakta hoon:\n- Leave balance, leave history, holidays\n- Attendance, missing punch, working hours, shift\n- Payslip, salary breakup, deductions\n- Profile, team, birthdays, announcements\n- Leave / WFH / comp-off apply ya cancel (agar aapke liye on hai)\n- Manager/Admin ke liye: pending approvals dekhna, ek request approve ya reject karna\n- Kisi bhi feature ko kaise use karein (step-by-step)\nBas simple likhiye, jaise: 'meri leave balance kitni hai'.",
    english: "Here's what I can help with in TorchX Talent:\n- Leave balance, leave history, holidays\n- Attendance, missing punches, working hours, shift\n- Payslip, salary breakup, deductions\n- Profile, team, birthdays, announcements\n- Apply or cancel leave / WFH / comp-off (if enabled for you)\n- For managers/admins: view pending approvals, approve or reject a single request\n- How to use any feature, step by step\nJust type it simply, for example: 'what is my leave balance'.",
    hindi: "मैं TorchX Talent में आपकी ये मदद कर सकता हूँ:\n- लीव बैलेंस, लीव हिस्ट्री, छुट्टियाँ\n- अटेंडेंस, मिसिंग पंच, वर्किंग आवर्स, शिफ़्ट\n- पेस्लिप, सैलरी ब्रेकअप, डिडक्शन\n- प्रोफ़ाइल, टीम, बर्थडे, अनाउंसमेंट\n- लीव / WFH / कंप-ऑफ़ अप्लाई या कैंसल (अगर आपके लिए चालू है)\n- मैनेजर/एडमिन के लिए: पेंडिंग अप्रूवल देखना, एक रिक्वेस्ट अप्रूव या रिजेक्ट करना\n- किसी भी फ़ीचर का इस्तेमाल कैसे करें (स्टेप-बाय-स्टेप)\nबस सीधे लिखिए, जैसे: 'मेरी लीव बैलेंस कितनी है'।",
  },
  approve_not_for_employee: {
    hinglish: "Leave approve karna aapke manager ya HR ka kaam hai, chatbot se aap khud approve nahi kar sakte. Aap ye kar sakte hain: 'leave apply karni hai' likhkar nayi leave lagayein, ya 'meri leave history' se apni request ka status dekhein. Jaldi chahiye to apne manager se kahiye.",
    english: "Approving leave is done by your manager or HR, so you can't approve it yourself through the chatbot. You can apply for leave by typing 'I want to apply leave', or check your request with 'my leave history'. If it's urgent, please ask your manager.",
    hindi: "लीव अप्रूव करना आपके मैनेजर या HR का काम है, आप चैटबॉट से खुद अप्रूव नहीं कर सकते। आप 'लीव अप्लाई करनी है' लिखकर नई लीव लगा सकते हैं, या 'मेरी लीव हिस्ट्री' से अपनी रिक्वेस्ट का स्टेटस देख सकते हैं। जल्दी हो तो अपने मैनेजर से कहिए।",
  },
  language_ok: {
    hinglish: "Haan, main English, Hindi aur Hinglish teeno samajhta hoon. Aap jis me chahein likhiye, jaise: 'meri leave balance kitni hai' ya 'kal ki leave laga do'.",
    english: "Yes, I understand English, Hindi and Hinglish. Write in whichever you like, for example: 'what is my leave balance' or 'apply leave for tomorrow'.",
    hindi: "हाँ, मैं English, Hindi और Hinglish तीनों समझता हूँ। आप जिसमें चाहें लिखिए, जैसे: 'मेरी लीव बैलेंस कितनी है' या 'कल की लीव लगा दो'।",
  },
  actions_off: {
    hinglish: "Abhi chatbot se actions (leave apply, approve wagairah) band hain. Ye kaam TorchX Talent app ke andar se kijiye.",
    english: "Actions through this assistant (such as applying for leave or approving requests) are currently switched off for your account. Please complete this in the TorchX Talent app, or ask your administrator to enable it.",
    hindi: "अभी चैटबॉट से एक्शन (लीव अप्लाई, अप्रूव आदि) बंद हैं। यह काम TorchX Talent ऐप के अंदर से कीजिए।",
  },
  role_not_allowed: {
    hinglish: "Ye kaam aapke role ke liye chatbot se available nahi hai. Aap ise TorchX Talent app me jaakar ya HR se karwa sakte hain.",
    english: "This isn't available through the chatbot for your role. You can do it from the TorchX Talent app or ask HR.",
    hindi: "यह काम आपके रोल के लिए चैटबॉट से उपलब्ध नहीं है। आप इसे TorchX Talent ऐप में जाकर या HR से करवा सकते हैं।",
  },
  thanks: {
    hinglish: "Koi baat nahi! Aur kuch chahiye to bataiye.",
    english: "You're welcome! Let me know if you need anything else.",
    hindi: "कोई बात नहीं! और कुछ चाहिए तो बताइए।",
  },
  bye: {
    hinglish: "Theek hai, phir milte hain. Dhyan rakhiye!",
    english: "Alright, see you later. Take care!",
    hindi: "ठीक है, फिर मिलते हैं। ध्यान रखिए!",
  },
  sensitive: {
    hinglish: "Aapne jo bataya wo sunke mujhe chinta hui. Aap akele nahi hain. Please HR ya kisi bharosemand insaan se abhi baat kijiye. Agar aap khud ko nuksan pahunchane ka soch rahe hain to turant Tele-MANAS helpline 14416 par call kijiye ya apne nazdeeki emergency service se sampark kijiye.",
    english: "What you shared worries me, and you're not alone. Please talk to HR or someone you trust right now. If you are thinking of harming yourself, call the Tele-MANAS helpline at 14416 or contact local emergency services immediately.",
    hindi: "आपने जो बताया उसे सुनकर मुझे चिंता हुई। आप अकेले नहीं हैं। कृपया अभी HR या किसी भरोसेमंद इंसान से बात करें। अगर आप खुद को नुकसान पहुँचाने के बारे में सोच रहे हैं तो तुरंत Tele-MANAS हेल्पलाइन 14416 पर कॉल करें या नज़दीकी इमरजेंसी सेवा से संपर्क करें।",
  },
  tool_self_only: {
    hinglish: "Main sirf aapka apna data (leave, attendance, profile) dikha sakta hoon. Kisi aur ka data chatbot se nahi dikhega, uske liye app me jaayiye.",
    english: "I can only show your own data (leave, attendance, profile). Other people's data isn't available through the chatbot, please use the app for that.",
    hindi: "मैं सिर्फ़ आपका अपना डेटा (छुट्टी, अटेंडेंस, प्रोफ़ाइल) दिखा सकता हूँ। किसी और का डेटा चैटबॉट से नहीं दिखेगा, उसके लिए ऐप में जाइए।",
  },
  offline: {
    hinglish: "Assistant abhi available nahi hai. Thodi der baad dobara try kijiye.",
    english: "The assistant isn't available right now. Please try again in a little while.",
    hindi: "असिस्टेंट अभी उपलब्ध नहीं है। थोड़ी देर बाद दोबारा कोशिश करें।",
  },
  error: {
    hinglish: "Kuch gadbad ho gayi. Thodi der baad dobara try kijiye.",
    english: "Something went wrong. Please try again in a little while.",
    hindi: "कुछ गड़बड़ हो गई। थोड़ी देर बाद दोबारा कोशिश करें।",
  },
};

const LANGS = ["hinglish", "english", "hindi"];

const t = (key, lang = "hinglish", vars = {}) => {
  const entry = T[key];
  if (!entry) throw new Error(`Unknown template: ${key}`);
  const chosen = LANGS.includes(lang) ? lang : "hinglish";
  const values = { support: supportRef(chosen), ...vars };
  return entry[chosen].replace(/\{(\w+)\}/g, (m, name) => (name in values ? values[name] : m));
};

const empathy = (emotion, lang) => {
  const key = `empathy_${emotion}`;
  return T[key] ? t(key, lang) : "";
};

const ticketExtra = (lang) => (TICKET_ENABLED ? t("unresolved_ticket_extra", lang) : "");

module.exports = { t, empathy, ticketExtra, TEMPLATE_KEYS: Object.keys(T), LANGS };
