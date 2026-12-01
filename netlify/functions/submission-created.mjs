const santaEmail = 'santa@theblessingbox.com';
const adultEmailField = ['email', 'Adult’s email address', 254];
const adultFields = [
  ['adult-full-name', 'Adult’s full name', 80],
  adultEmailField
];

const kitFields = [
  ['experience-count', 'Number of Blessing Box Experiences', 1],
  ...adultFields
];

const forms = new Map([
  ['christmas-wish', {
    subject: 'A Christmas Wish for Santa',
    fields: [
      ['first-name', 'Child’s first name', 80],
      ['christmas-wish', 'Christmas wish', 2000],
      ['would-give', 'What they would give', 2000],
      adultEmailField
    ]
  }],
  ['christmas-wish-from-santa', {
    subject: 'Blessing Box Experience Request from Santa',
    fields: kitFields
  }],
  ['blessing-box-experience', {
    subject: 'Blessing Box Experience Request',
    fields: [
      ...kitFields,
      ['blessing-box-source', 'Gift from', 30]
    ]
  }],
  ['blessing-box-adventure', {
    subject: 'Blessing Box Adventure Request',
    fields: [
      ['adventure-count', 'Number of Blessing Box Adventures', 1],
      ['adult-full-name', 'Adult’s full name', 80],
      adultEmailField
    ]
  }],
  ['blessing-box-for-others', {
    subject: 'Blessing Box Experience Request from Someone Other Than Santa',
    fields: kitFields
  }]
]);

const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHTML(value) {
  return value.replace(/[&<>"']/g, character => htmlEntities[character]);
}

// Netlify invokes this reserved function for verified form submissions.
export default async function handleSubmission(request) {
  const { payload: { id, form_name: formName, data } } = await request.json();
  const form = forms.get(formName);
  if (!form || data['bot-field']) return new Response(null, { status: 204 });
  const email = typeof data.email === 'string' ? data.email.trim() : '';
  if (!email || email.toLowerCase() === santaEmail) return new Response(null, { status: 204 });
  if (formName === 'christmas-wish' && data['adult-permission'] !== 'yes') {
    return new Response(null, { status: 204 });
  }

  const rows = [];
  for (const [field, label, limit] of form.fields) {
    const value = typeof data[field] === 'string' ? data[field].trim() : '';
    if (!value || value.length > limit) throw new Error(`Invalid field in ${formName}: ${field}`);
    rows.push([label, value]);
  }
  if (['blessing-box-experience', 'christmas-wish-from-santa', 'blessing-box-for-others'].includes(formName)) {
    const postalCode = typeof data['postal-code'] === 'string' ? data['postal-code'].trim() : '';
    if (postalCode.length > 20) throw new Error(`Invalid postal code in ${formName}`);
    if (postalCode) rows.push(['ZIP or postal code', postalCode]);
  }
  if (data['experience-count'] && !/^[1-4]$/.test(data['experience-count'].trim())) {
    throw new Error(`Invalid kit quantity in ${formName}`);
  }
  if (formName === 'blessing-box-experience'
      && !['Santa', 'Someone other than Santa'].includes(data['blessing-box-source'])) {
    throw new Error('Invalid gift source');
  }
  if (formName === 'blessing-box-adventure' && !/^[1-4]$/.test(data['adventure-count'].trim())) {
    throw new Error('Invalid Adventure quantity');
  }
  if (formName === 'christmas-wish') rows.push(['Adult permission to send the wish', 'Confirmed']);
  if (!/^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(email)) {
    throw new Error(`Invalid email address in ${formName}`);
  }

  const apiKey = Netlify.env.get('RESEND_API_KEY');
  const from = Netlify.env.get('WISH_EMAIL_FROM') || `The Blessing Box <${santaEmail}>`;
  if (!apiKey) {
    throw new Error('Form email delivery requires RESEND_API_KEY');
  }
  if (!id) throw new Error('Netlify submission ID is missing');

  const intro = 'Submitted through The Blessing Box website.';
  const message = {
    from,
    to: [email],
    reply_to: santaEmail,
    subject: form.subject,
    text: [form.subject, intro, ...rows.map(([label, value]) => `${label}\n${value}`)].join('\n\n'),
    html: `<h1>${escapeHTML(form.subject)}</h1><p>${intro}</p>`
      + rows.map(([label, value]) => `<h2>${escapeHTML(label)}</h2><p>${escapeHTML(value).replace(/\r?\n/g, '<br>')}</p>`).join('')
  };
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `blessing-box-submission-${id}`
    },
    body: JSON.stringify(message)
  });
  if (!response.ok) throw new Error(`Form email provider returned status ${response.status}`);

  return new Response(null, { status: 204 });
}
