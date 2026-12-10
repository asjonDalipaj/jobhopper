import { test } from 'node:test';
import assert from 'node:assert/strict';
import { personioJobsFromXml } from '../sources/personio.js';

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<workzag-jobs>
<position>
  <id>2569068</id>
  <office>Remote</office>
  <additionalOffices><office>Berlin</office><office>Barcelona</office></additionalOffices>
  <department>Development</department>
  <name>Senior Backend Engineer &amp; Architect (m/f/d)</name>
  <jobDescriptions><jobDescription><name>Role</name><value><![CDATA[<p>ignored: the combined text is used</p>]]></value></jobDescription></jobDescriptions>
  <jobDescriptionCombined><![CDATA[<h1>About the role</h1><p>You build the <strong>core</strong> product.</p>]]></jobDescriptionCombined>
  <employmentType>permanent</employmentType>
  <schedule>full-time</schedule>
  <createdAt>2026-12-01T09:00:00+00:00</createdAt>
</position>
<position><id>7</id><name>Intern</name><office>Madrid</office><employmentType>intern</employmentType><schedule>full-time</schedule></position>
<position><name>No id is skipped</name></position>
</workzag-jobs>`;

test('personioJobsFromXml maps the public XML feed to SourceJob', () => {
  const jobs = personioJobsFromXml({ name: 'Acme', token: 'acme-gmbh' }, xml);
  assert.equal(jobs.length, 2);
  assert.deepEqual(jobs[0], {
    externalId: '2569068',
    source: 'personio',
    company: 'Acme',
    title: 'Senior Backend Engineer & Architect (m/f/d)',
    location: 'Remote; Berlin; Barcelona',
    workplaceType: 'Remote',
    employmentType: 'Full-time',
    url: 'https://acme-gmbh.jobs.personio.de/job/2569068?language=en',
    description: 'About the role You build the core product.',
    postedAt: '2026-12-01T09:00:00+00:00',
  });
  assert.equal(jobs[1]!.employmentType, 'Intern');
  assert.equal(jobs[1]!.postedAt, null);
  assert.equal(jobs[1]!.workplaceType, null);
});

test('personioJobsFromXml tolerates an empty or broken feed', () => {
  assert.deepEqual(personioJobsFromXml({ name: 'A', token: 'a' }, ''), []);
  assert.deepEqual(personioJobsFromXml({ name: 'A', token: 'a' }, '<html>not found</html>'), []);
});
