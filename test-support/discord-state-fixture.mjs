// P1-K2 synthetic iseol data/*.json fixture. Shapes follow the apps/discord TypeScript types (StoredProject,
// StoredProjectTask, ContestVote, DailyScrumRecord, ReviewState, CalendarMapping, CommitFeedState,
// GitHubAutomationPollState). Every value is invented; no real guild, user, repository or token appears here.
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const repo=(owner,name)=>({owner,repo:name,url:'https://github.com/'+owner+'/'+name});
export const SYNTHETIC_SECRET_MARKER='synthetic-refresh-token-must-never-leave-the-file';

export function discordStateFixture(){
 const fe=repo('synthetic-org','alpha-web'),be=repo('synthetic-org','alpha-api'),solo=repo('synthetic-org','beta-mono');
 return {
  'projects.json':[
   {id:'a1b2c3d4e5f6',name:'Synthetic Alpha',guildId:'900000000000000001',categoryId:'900000000000000010',organization:'synthetic-org',frontend:fe,backend:be,
    repositories:[{...fe,role:'frontend'},{...be,role:'backend'}],frontendHookId:101,backendHookId:102,frontendAutomationHookId:201,backendAutomationHookId:202,
    frontendLogChannelId:'900000000000000011',backendLogChannelId:'900000000000000012',calendarId:'synthetic-calendar@group.example',calendarUrl:'https://calendar.example/synthetic-alpha',
    calendarChannelId:'900000000000000013',calendarPanelMessageId:'900000000000000014',hubPanelMessageId:'900000000000000015',hubGuideMessageId:'900000000000000016',
    scrumChannelId:'900000000000000017',scrumPanelMessageId:'900000000000000018',figmaUrl:'https://www.figma.com/design/SYNFIGMA01/alpha',figmaFileKey:'SYNFIGMA01',
    figmaChannelId:'900000000000000019',figmaGuideMessageId:'900000000000000020',figmaWebhookId:'synthetic-webhook-1',figmaLastVersionId:'1234567890',figmaKnownCommentIds:['c-1','c-2'],
    notionUrl:'https://www.notion.so/synthetic-alpha',notionPageId:'00000000000000000000000000000001',notionChannelId:'900000000000000021',notionGuideMessageId:'900000000000000022',
    notionLastEditedTime:'2026-11-30T01:02:03.000Z'},
   // Legacy single-repository record: same repo in both slots, no role list, no integrations.
   {id:'f6e5d4c3b2a1',name:'Synthetic Beta',guildId:'900000000000000002',categoryId:'900000000000000030',organization:'synthetic-org',frontend:solo,backend:solo,frontendHookId:301},
  ],
  'project-tasks.json':[
   {id:'0a0b0c0d0e0f',projectId:'a1b2c3d4e5f6',guildId:'900000000000000001',creatorDiscordId:'800000000000000001',githubUsername:'synthetic-dev',repositorySide:'frontend',
    repository:'synthetic-org/alpha-web',issueNumber:7,issueUrl:'https://github.com/synthetic-org/alpha-web/issues/7',calendarEventId:'synthetic-event-7',
    discordChannelId:'900000000000000011',discordMessageId:'900000000000000099',title:'합성 로그인 화면',body:'합성 본문\n- 항목',start:'2026-12-01T00:00:00.000Z',end:'2026-12-03T14:59:00.000Z',
    status:'open',createdAt:'2026-11-30T00:00:00.000Z',updatedAt:'2026-11-30T00:00:00.000Z'},
   {id:'1a1b1c1d1e1f',projectId:'f6e5d4c3b2a1',guildId:'900000000000000002',creatorDiscordId:'800000000000000002',repositorySide:'backend',repository:'synthetic-org/beta-mono',
    issueNumber:12,issueUrl:'https://github.com/synthetic-org/beta-mono/issues/12',title:'Synthetic API',body:'',start:'2026-12-02',end:'2026-12-02',
    status:'completed',createdAt:'2026-11-29T00:00:00.000Z',updatedAt:'2026-12-01T00:00:00.000Z'},
  ],
  'contest-votes.json':[
   {id:'vote01',guildId:'900000000000000001',channelId:'900000000000000040',messageId:'900000000000000041',deadlineReminderMessageId:'900000000000000042',title:'합성 공모전',
    url:'https://portal.example/contest/1',sources:['위비티'],field:'IT',target:'대학생',host:'합성 재단',sponsor:'합성 후원',period:'2026-12-01 ~ 2026-12-31',initialDeadlineDays:30,
    deadlineDate:'2026-12-31',deadlineLastRenderedDate:'2026-12-04',totalPrize:'100만원',firstPrize:'50만원',homepage:'https://contest.example',attachments:[{name:'요강.pdf',url:'https://portal.example/a.pdf'}],
    status:'open',eligibleVoterIds:['800000000000000001','800000000000000002','800000000000000003'],majority:2,voterIds:['800000000000000002','800000000000000001'],finalized:true,
    prepCategoryId:'900000000000000043',createdAt:'2026-12-01T00:00:00.000Z'},
   {id:'vote02',guildId:'900000000000000002',channelId:'900000000000000050',messageId:'900000000000000051',title:'Legacy synthetic contest',url:'https://portal.example/contest/2',
    voterIds:[],finalized:false,createdAt:'2026-11-01T00:00:00.000Z'},
  ],
  'daily-scrum.json':{
   records:[
    {guildId:'900000000000000001',projectId:'a1b2c3d4e5f6',userId:'800000000000000001',date:'2026-12-01',todo:'합성 할 일',did:'합성 한 일',channelId:'900000000000000017',messageId:'900000000000000060',updatedAt:'2026-12-01T00:10:00.000Z'},
    {guildId:'900000000000000001',projectId:'a1b2c3d4e5f6',userId:'800000000000000002',date:'2026-12-01',todo:'',did:'synthetic',channelId:'900000000000000017',messageId:'900000000000000061',updatedAt:'2026-12-01T00:20:00.000Z'},
   ],
   reminderDates:{'900000000000000001:900000000000000017':'2026-12-01','a1b2c3d4e5f6':'2026-11-30'},
  },
  'review-state.json':[{repository:'synthetic-org/alpha-web',pullNumber:3,headSha:'0123456789abcdef0123456789abcdef01234567',reviewedAt:'2026-12-01T03:00:00.000Z'}],
  'calendar-state.json':[
   {externalKey:'a1b2c3d4e5f6:synthetic-org/alpha-web:issue:7',projectId:'a1b2c3d4e5f6',calendarId:'synthetic-calendar@group.example',eventId:'synthetic-event-7',source:'issue',repository:'synthetic-org/alpha-web',number:7},
   {externalKey:'a1b2c3d4e5f6:discord:1',projectId:'a1b2c3d4e5f6',calendarId:'synthetic-calendar@group.example',eventId:'synthetic-event-d1',source:'discord'},
  ],
  'github-commit-feed.json':[
   {key:'900000000000000001:a1b2c3d4e5f6:frontend',guildId:'900000000000000001',projectId:'a1b2c3d4e5f6',side:'frontend',seenEventIds:['e1','e2'],seenCommitShas:['abc1234'],initializedAt:'2026-11-30T00:00:00.000Z'},
  ],
  'github-automation-polling.json':{repositories:{'a1b2c3d4e5f6:synthetic-org/alpha-api':{milestones:{'1':'open|2026-12-31','2':'closed|'}}}},
  // Files that stay in apps/discord: present so the report can show they are retained and untouched.
  'contest-feed.json':[{guildId:'900000000000000001',categoryId:'900000000000000010',channelId:'900000000000000070',postedKeys:['k1'],remindedKeys:[],createdAt:'2026-11-01T00:00:00.000Z',lastSyncedAt:'2026-12-01T00:00:00.000Z'}],
  'github-users.json':[{guildId:'900000000000000001',discordUserId:'800000000000000001',githubLogin:'synthetic-dev',connectedAt:'2026-11-01T00:00:00.000Z'}],
 };
}

// Writes the fixture (pretty JSON, as the bot writes it) plus a synthetic plaintext OAuth file that must never be read.
export function writeDiscordStateFixture(dir,data=discordStateFixture()){
 mkdirSync(dir,{recursive:true});
 for(const [name,value] of Object.entries(data))writeFileSync(join(dir,name),JSON.stringify(value,null,2));
 writeFileSync(join(dir,'google-oauth.json'),JSON.stringify({refreshToken:SYNTHETIC_SECRET_MARKER}));
 return dir;
}
