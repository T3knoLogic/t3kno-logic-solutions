/**
 * Cold-call playbook (Bonsai Solutions). Source: Candace Marquette's call plan.
 * Industry openers, discovery questions, objection replies, and the two-step offer.
 */
(function () {
  'use strict';

  const BRAND = 'Bonsai Solutions';

  const OPENERS = {
    standard: [
      `Hi, this is [your name] with ${BRAND}. I know I'm calling out of the blue. Do you have a moment?`,
      'We help businesses improve their online presence and find ways to make running the business easier through technology.',
      "I'm reaching out to introduce ourselves and see if there's anything your business could use a little help with right now.",
    ],
    power: [
      `Hi, this is [your name] with ${BRAND}. I know I'm calling you out of the blue, but do you have just a moment?`,
      `I'm reaching out because ${BRAND} gives businesses like yours the power to streamline operations, capture more leads, and make technology work smarter, so you have more time for the work you love.`,
      'Be honest with me: does that sound intriguing, or am I boring you already? (Laugh lightly and let them answer.)',
    ],
  };

  const HOOKS = [
    'If your business had superpowers, which one would you want first: more leads, faster follow-up, or more time?',
    'What would you do with an extra 10 hours a week if your systems took some of the repetitive work off your plate?',
    'If you stepped away from your business for a week, would everything keep moving, or would it come to a halt?',
    "What if your business didn't need you to remember everything, chase everything, and manage every little detail?",
    'Are you running your business, or is your business running you?',
  ];

  const GENERAL_QUESTIONS = [
    'How do new customers find you today: referrals, Google, or your website?',
    'When someone asks for a quote or an appointment, what happens next?',
    'Is there anything you wish took less time?',
    'Who else would weigh in on a decision like this?',
  ];

  const BUDGET_QUESTIONS = [
    'Have you set aside a budget for improving your website or business systems, or are you still exploring what is possible?',
    'Do you have a general investment range in mind for getting this done?',
  ];

  const WHAT_WE_DO =
    `${BRAND} helps businesses use technology to work smarter: business websites, customer management (CRM), workflow automation, and custom tools. We look at how a business operates first, then recommend what makes a real difference. No one-size-fits-all packages.`;

  const DIFFERENT =
    'We understand what a business actually needs before recommending technology. We do not sell one-size-fits-all solutions.';

  const ALREADY_HAVE_SITE =
    "That's wonderful. We're not looking to replace something that's working. What we look at is whether your website and business systems work together to bring in inquiries, follow up with customers, and turn those inquiries into business. Sometimes the opportunity is making what you already have work harder.";

  const TWO_STEP = [
    'We have a two-step process.',
    `First, a free ${'{discovery}'}-minute discovery call to learn about your business, what you want to improve, and whether we're a good fit.`,
    'If there is a fit, the next step is a $250 strategy consultation with Robert, our technical architect. He takes a deeper look, designs a solution, and you get a written assessment with a recommended project scope.',
    'If you move forward with a qualifying project, the $250 is credited toward your build.',
  ];

  const INDUSTRIES = [
    {
      id: 'general',
      label: 'General business',
      match: null,
      opener: "I'm reaching out to introduce ourselves and see if there's anything your business could use a little help with right now.",
      questions: [],
      opportunities: ['Websites', 'Lead capture', 'Customer follow-up', 'Automation'],
    },
    {
      id: 'plumbing',
      label: 'Plumbing',
      match: /plumb/i,
      opener:
        'We work with businesses to improve their online presence and make customer inquiries easier to manage. How does your company handle new customer inquiries and service requests today?',
      questions: ['When a call comes in after hours, what happens to it?', 'How do you follow up on estimates that have not been accepted?'],
      opportunities: ['Websites', 'Service request forms', 'Lead capture', 'Customer follow-up'],
    },
    {
      id: 'home_services',
      label: 'HVAC / electrical / home services',
      match: /hvac|heating|air ?condition|electric|handyman|contractor|pest|garage door|pool/i,
      opener:
        'We work with service businesses to make customer inquiries and service requests easier to manage. How do new requests come in today, and what happens next?',
      questions: ['How do you remind customers about seasonal maintenance?', 'How do you follow up on estimates that have not been accepted?'],
      opportunities: ['Service request forms', 'Lead capture', 'Maintenance reminders', 'Customer follow-up'],
    },
    {
      id: 'roofing',
      label: 'Roofing',
      match: /roof/i,
      opener:
        'We work with businesses on their digital presence and technology. Roofing companies often handle a lot of estimates and inquiries. Is there anything in that process you would like to make easier?',
      questions: ['How many estimates go out in a typical month, and how do you follow up on them?', 'Do you show past projects anywhere online?'],
      opportunities: ['Quote request forms', 'Project galleries', 'Lead capture', 'Follow-up systems'],
    },
    {
      id: 'auto_repair',
      label: 'Auto repair',
      match: /auto|car repair|mechanic|tire|collision|body shop|transmission|oil change/i,
      opener:
        'We help businesses use technology to simplify customer interactions. How do customers schedule appointments or request service with your shop today?',
      questions: ['Do you send customers reminders when service is due?', 'How do you collect reviews after a job?'],
      opportunities: ['Appointment requests', 'Service listings', 'Customer reminders', 'Review collection'],
    },
    {
      id: 'landscaping',
      label: 'Landscaping / gardening',
      match: /landscap|garden|lawn|tree service|irrigation|hardscap/i,
      opener:
        'We help businesses strengthen their online presence and connect with customers. Are you looking to grow your customer base, or make it easier for people to request estimates?',
      questions: [
        'When someone requests an estimate through your website, how do you follow up with them?',
        "Do you have a system that reminds you to follow up with customers who haven't accepted an estimate yet?",
        'Are most of your new customers coming from referrals, Google, or your website?',
        'How do you keep track of repeat customers and seasonal maintenance opportunities?',
      ],
      opportunities: ['Project galleries', 'Quote forms', 'Seasonal promotions', 'Online visibility'],
      painPoints: [
        ['Missing customer inquiries', 'Better lead capture and notifications'],
        ['Slow estimate follow-ups', 'Automated follow-up systems'],
        ['Too much admin work', 'Workflow automation'],
        ['Poor online visibility', 'Website and local search improvements'],
        ['Losing repeat customers', 'CRM and seasonal follow-up'],
      ],
    },
    {
      id: 'dental',
      label: 'Dental practice',
      match: /dent|orthodon|oral/i,
      opener:
        'We work with businesses on digital solutions that improve the customer experience. Is your practice exploring ways to make patient communication or appointment requests easier?',
      questions: ['How do new patients request an appointment today?', 'Are intake forms still on paper?'],
      opportunities: ['Websites', 'Appointment inquiries', 'Patient forms', 'Communication systems'],
    },
    {
      id: 'restaurant',
      label: 'Restaurant',
      match: /restaurant|cafe|café|diner|grill|pizz|bistro|taqueria|bar\b|catering|food truck/i,
      opener:
        'We help businesses improve their online presence and customer experience. Do you have plans to improve how customers find you, view your menu, or connect with you?',
      questions: ['How do customers see your current menu online?', 'How do catering or large orders come in?'],
      opportunities: ['Online menus', 'Ordering integrations', 'Reservations', 'Catering inquiries', 'Promotions'],
    },
    {
      id: 'cleaning',
      label: 'Cleaning company',
      match: /clean|maid|janitor|pressure wash|carpet/i,
      opener:
        'We help service businesses make it easier for customers to find them and request services. How do you handle new cleaning requests and estimates today?',
      questions: ['How do you manage recurring customers and their schedules?'],
      opportunities: ['Websites', 'Quote requests', 'Booking inquiries', 'Recurring customer management'],
    },
    {
      id: 'home_based',
      label: 'Home-based business',
      match: /home.?based|etsy|freelanc|consultant|tutor|photograph/i,
      opener:
        'We help small businesses establish and improve their online presence. Have you considered a website, or making it easier for customers to find and buy your services online?',
      questions: ['How do customers pay you today?'],
      opportunities: ['Websites', 'Online booking', 'Payment options', 'Service showcases'],
    },
    {
      id: 'beauty',
      label: 'Hair stylist / beauty',
      match: /salon|hair|barber|beauty|nail|spa|lash|brow|esthetic/i,
      opener:
        'We help businesses improve their digital presence and customer experience. Are you using technology to manage appointments and attract new clients?',
      questions: ['How do clients book with you today?', 'Where do new clients see your work?'],
      opportunities: ['Booking systems', 'Service and pricing pages', 'Portfolios', 'Client communication'],
    },
    {
      id: 'boutique',
      label: 'Boutique / retail',
      match: /boutique|apparel|clothing|gift shop|retail|jewel/i,
      opener:
        'We help businesses grow their online presence and explore digital sales. Has your boutique considered expanding its online shopping experience?',
      questions: ['How much of your sales happen online today?'],
      opportunities: ['Online storefronts', 'Product catalogs', 'Promotions', 'Customer retention'],
    },
    {
      id: 'bakery',
      label: 'Bakery',
      match: /bake|cake|pastr|donut|cookie|dessert/i,
      opener:
        'We help businesses make it easier for customers to discover and connect with them online. Do customers have a way to request custom orders or catering online?',
      questions: ['How do custom cake or catering orders come in today?'],
      opportunities: ['Online menus', 'Custom order forms', 'Catering inquiries', 'Online ordering'],
    },
  ];

  /** "If they say…" → "You respond…" (works across industries). */
  const RESPONSES = [
    ['Most of our business comes from referrals.', "That's great. A professional website and local search visibility help more people discover you beyond referrals."],
    ['We get leads through our website.', 'Wonderful. We can help the site capture more inquiries and connect those leads to a reliable follow-up system.'],
    ['People usually call us.', "That's great. A simple CRM keeps customer information and follow-ups organized so opportunities don't get overlooked."],
    ["We don't get enough leads.", 'We can improve your website and local online visibility so more customers can find and contact you.'],
    ['We have trouble following up on estimates.', 'That is where automation helps: follow-up reminders and workflows that keep you in touch with potential customers.'],
    ['Everything is done manually.', 'We can automate repetitive tasks and build more efficient workflows, so you spend less time on paperwork.'],
    ['We have too many customers to keep track of.', 'A CRM puts customer information, communication, and follow-ups in one place.'],
    ['Our website is outdated.', 'We build modern, professional websites that showcase your services and make it easy to request estimates.'],
    ['We need more repeat customers.', 'Follow-up systems make it easy to stay in touch and reconnect with customers about seasonal services.'],
    ["We don't have time to manage everything.", 'We can find ways to simplify your operations with automation and custom systems.'],
    ["We're doing just fine.", "That's wonderful. We may still help your existing systems run more efficiently as you grow."],
  ];

  /** The ten objections. ids match the server's CALL_OBJECTIONS. */
  const OBJECTIONS = [
    {
      id: 'not_interested',
      label: "We're not interested",
      reply: "I completely understand. Before I let you go, may I ask if you're already happy with how your website and customer follow-up are working?",
      tip: "If they say yes, thank them and move on. Don't argue.",
    },
    {
      id: 'have_website',
      label: 'We already have a website',
      reply: "That's great. We're not looking to replace something that's working. We're interested in whether it's bringing in inquiries and supporting the way you run your business.",
      tip: 'Look for an improvement, not a reason to criticize.',
    },
    {
      id: 'have_someone',
      label: 'We already have someone',
      reply: 'Wonderful, having support is important. Is your current setup meeting all your needs, or are there areas you would still like to improve?',
      tip: 'Respect existing relationships.',
    },
    {
      id: 'enough_customers',
      label: "We don't need more customers",
      reply: "That's wonderful. Then the opportunity may be making your operations more efficient instead. Is there anything you wish took less time?",
      tip: 'Explore efficiency instead of growth.',
    },
    {
      id: 'too_busy',
      label: "We're too busy",
      reply: 'I understand, and that is one reason businesses look at better systems. Would it be okay if I reached back out at a better time?',
      tip: 'Ask permission to follow up and set a callback date.',
    },
    {
      id: 'cost',
      label: 'How much does it cost?',
      reply:
        "It depends on what your business needs, so we don't recommend anything before we understand your situation. The first step is a free 15-minute discovery call. If there's a fit, the strategy consultation with Robert is $250, and it's credited toward a qualifying build.",
      tip: "Don't quote a project price without understanding scope.",
    },
    {
      id: 'why_250',
      label: 'Why pay $250 just to talk?',
      reply:
        "Fair question. It's a dedicated working session with Robert, our technical architect, and you leave with a written assessment and recommended project scope. It's a professional assessment, not a sales call, and it's credited toward a qualifying build.",
      tip: 'Explain the deliverable. Offer the free discovery call first if they are unsure.',
    },
    {
      id: 'email_me',
      label: 'Can you just email me?',
      reply: "Absolutely. What's the best email? I'll send a short introduction. Is there a particular area you'd like us to focus on?",
      tip: 'Get the email and the real interest. Use Send info email.',
      action: 'info',
    },
    {
      id: 'no_budget',
      label: 'No budget right now',
      reply: 'I completely understand, timing matters. Would it help if I sent you our information so you have it when improving your systems becomes a priority?',
      tip: "Don't pressure someone who isn't ready.",
      action: 'info',
    },
    {
      id: 'think',
      label: 'I need to think about it',
      reply: "Of course, it's important to make the right decision. Would it help if I sent a summary of how the consultation works? When would be a good time to check back?",
      tip: 'Agree on a follow-up date.',
      action: 'info',
    },
  ];

  const SUPERPOWERS = [
    ['leads', 'More leads'],
    ['follow_up', 'Faster follow-up'],
    ['time', 'More time back (automation)'],
    ['organized', 'Customers organized (CRM)'],
    ['found_online', 'Easier to find online'],
    ['booking', 'Easier booking or ordering'],
  ];

  const CALL_GOALS = [
    'Introduce Bonsai Solutions.',
    'Find out whether the business has a real need.',
    'Identify the decision maker.',
    'Book the free discovery call, or the $250 strategy consultation when they are ready.',
    "Don't promise anything we haven't confirmed we can deliver. Don't pressure anyone.",
  ];

  function matchIndustry(text) {
    const t = String(text || '');
    if (!t.trim()) return 'general';
    const hit = INDUSTRIES.find((row) => row.match && row.match.test(t));
    return hit ? hit.id : 'general';
  }

  function industry(id) {
    return INDUSTRIES.find((row) => row.id === id) || INDUSTRIES[0];
  }

  window.T3KNO_PLAYBOOK = {
    BRAND,
    OPENERS,
    HOOKS,
    GENERAL_QUESTIONS,
    BUDGET_QUESTIONS,
    WHAT_WE_DO,
    DIFFERENT,
    ALREADY_HAVE_SITE,
    TWO_STEP,
    INDUSTRIES,
    RESPONSES,
    OBJECTIONS,
    SUPERPOWERS,
    CALL_GOALS,
    matchIndustry,
    industry,
  };
})();
