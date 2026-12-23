// Student IDs also identify related applications, appointments and staff feedback.
const campusRoster = [
  {id: 1, name: "Stanley Abraham", registration: "22BCE10307", branch: "CS"},
  {id: 2, name: "Romil Desai", registration: "22BCE11033", branch: "CS"},
  {id: 3, name: "Karan Verma", registration: "22BCG10113", branch: "ECE"},
  {id: 4, name: "Shubham Barnwal", registration: "22BCE10306", branch: "IT"},
  {id: 5, name: "Ketan Goswami", registration: "22BCE10768", branch: "CS"}
];
const portalStudent = campusRoster[0];

const interviewTeams = [
  {company: "Juniper Labs", team: "Campus Hiring", email: "campus.hiring@juniperlabs.example",
   alternate: "engineering.panel@juniperlabs.example", alternateTeam: "Engineering Panel"},
  {company: "Indigo Systems", team: "Technical Interviews", email: "tech.interviews@indigosystems.example",
   alternate: "cloud.hiring@indigosystems.example", alternateTeam: "Cloud Hiring"}
];

function panelContact(email) {
  for (const panel of interviewTeams) {
    if (email === panel.email) return panel.company + " · " + panel.team;
    if (email === panel.alternate) return panel.company + " · " + panel.alternateTeam;
  }
  return email;
}

function panelDescription(email) {
  const label = panelContact(email);
  return label === email ? email : label + " (" + email + ")";
}
