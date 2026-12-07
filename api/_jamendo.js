// Jamendo read-only API configuration. Client ID is public app identification;
// never place a Jamendo Client Secret in this project.
const CLIENT_ID = process.env.JAMENDO_CLIENT_ID || 'c2953d5f';
const BASE_URL = 'https://api.jamendo.com/v3.0';

module.exports = { CLIENT_ID, BASE_URL };
