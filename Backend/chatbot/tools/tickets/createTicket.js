const { z, baseShape, askCommon, extractFields, fromRouteFields, validateTicket, confirmLines, executeTicket, formatTicket, redactTicketParams } = require("./ticketCore");
const { L } = require("./common");

module.exports = {
  name: "create_ticket",
  description: "Raises a helpdesk complaint or issue ticket (TorchX Voice) for the user after they confirm. Needs a category, a title and a description. Sensitive matters (harassment, fraud, threats, safety) are never taken in chat.",
  roles: ["employee", "manager", "admin"],
  params: z.object(baseShape()).strict(),
  required: ["category", "title", "description"],
  askFor: {
    category: {
      hinglish: "Kis tarah ki problem hai? Technology/tools, Salary/pay, Workload/stress, Manager, Colleague, Policy, Unfair treatment, Benefits ya Other?",
      english: "What kind of issue is it? Technology/tools, Salary/pay, Workload/stress, Manager, Colleague, Policy, Unfair treatment, Benefits or Other?",
      hindi: "किस तरह की समस्या है? टेक्नोलॉजी/टूल्स, सैलरी, वर्कलोड/तनाव, मैनेजर, कलीग, पॉलिसी, अनुचित व्यवहार, बेनिफ़िट्स या अन्य?",
    },
    title: askCommon.title,
    description: askCommon.description,
  },
  risk: "write",
  confirm: true,
  extract: (text, ctx, hint) => extractFields(text, hint),
  fromRoute: (routeParams) => fromRouteFields(routeParams),
  redactParams: redactTicketParams,
  validate: (ctx, p, deps) => validateTicket(ctx, p, deps, "complaint"),
  confirmDetails: (ctx, p, lang, data) => ({
    title: L(lang, "Ticket banana hai?", "Create this ticket?", "टिकट बनाना है?"),
    details: confirmLines(ctx, p, lang, data),
  }),
  execute: (ctx, p, deps) => executeTicket(ctx, deps),
  format: formatTicket,
};
