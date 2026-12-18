import { GAME_CONFIG } from '../config/systemConfig';
import type { WorldEngine } from '../engine/worldEngine';
import { CharacterTestRunner } from '../tests/characterTestSuite';
import { LivingWorldTestRunner } from '../tests/livingWorldTestSuite';
import { LoreTestRunner } from '../tests/loreTestSuite';
import { NPCTestRunner } from '../tests/npcTestSuite';
import { ProgressionTestRunner } from '../tests/progressionTestSuite';
import { RelationshipTestRunner } from '../tests/relationshipTestSuite';
import { ResilienceTestRunner } from '../tests/resilienceTestSuite';
import { StoryEventTestRunner } from '../tests/storyEventTestSuite';
import { CanonStoryTestRunner } from '../tests/canonStoryTestSuite';
import { DestinyTimelineTestRunner } from '../tests/destinyTimelineTestSuite';
import { PastLivesTestRunner } from '../tests/pastLivesTestSuite';
import { Chronicles1991TestRunner } from '../tests/chronicles1991TestSuite';
import { HallOfPastLivesTestRunner } from '../tests/hallOfPastLivesTestSuite';
import { SortingHatTestRunner } from '../tests/sortingHatTestSuite';
import { WorldMapTestRunner } from '../tests/worldMapTestSuite';
import { HallOfPastLivesStore } from '../pastLives/hallOfPastLivesStore';
import { HallOfPastLivesModal } from './hallOfPastLivesModal';
import { CharacterCreatorView } from './characterCreatorView';
import { CharacterProfileView } from './characterProfileView';
import { Chronicles1991View } from './chronicles1991View';
import { DestinyTimelineView } from './destinyTimelineView';
import { LivingWorldView } from './livingWorldView';
import { LoreView } from './loreView';
import { MultiplayerView } from './multiplayerView';
import { NPCSystemView } from './npcSystemView';
import { PastLivesView } from './pastLivesView';
import { PortalView } from './portalView';
import { RelationshipView } from './relationshipView';
import { StatusDashboardView } from './statusDashboardView';
import { StoryEventView } from './storyEventView';
import { TestRunnerView } from './testRunnerView';
import { WorldMapView } from './worldMapView';

type AppTab =
  | 'portal'
  | 'chronicles1991'
  | 'creator'
  | 'profile'
  | 'world'
  | 'npc'
  | 'relationship'
  | 'story'
  | 'living_world'
  | 'lore'
  | 'destiny'
  | 'past_lives'
  | 'multiplayer'
  | 'tests';

export class UIController {
  private readonly engine: WorldEngine;
  private readonly root: HTMLElement;
  private readonly resilienceRunner = new ResilienceTestRunner();
  private readonly characterTestRunner = new CharacterTestRunner();
  private readonly progressionTestRunner = new ProgressionTestRunner();
  private readonly worldMapTestRunner = new WorldMapTestRunner();
  private readonly npcTestRunner = new NPCTestRunner();
  private readonly relationshipTestRunner = new RelationshipTestRunner();
  private readonly storyEventTestRunner = new StoryEventTestRunner();
  private readonly livingWorldTestRunner = new LivingWorldTestRunner();
  private readonly loreTestRunner = new LoreTestRunner();
  private readonly canonStoryTestRunner = new CanonStoryTestRunner();
  private readonly destinyTimelineTestRunner = new DestinyTimelineTestRunner();
  private readonly pastLivesTestRunner = new PastLivesTestRunner();
  private readonly chronicles1991TestRunner = new Chronicles1991TestRunner();
  private readonly hallOfPastLivesTestRunner = new HallOfPastLivesTestRunner();
  private readonly sortingHatTestRunner = new SortingHatTestRunner();
  private readonly hallStore = new HallOfPastLivesStore();
  private readonly hallModal = new HallOfPastLivesModal();

  private portalView!: PortalView;
  private statusView!: StatusDashboardView;
  private chronicles1991View!: Chronicles1991View;
  private creatorView!: CharacterCreatorView;
  private profileView!: CharacterProfileView;
  private worldMapView!: WorldMapView;
  private npcView!: NPCSystemView;
  private relationshipView!: RelationshipView;
  private storyEventView!: StoryEventView;
  private livingWorldView!: LivingWorldView;
  private loreView!: LoreView;
  private destinyTimelineView!: DestinyTimelineView;
  private pastLivesView!: PastLivesView;
  private multiplayerView!: MultiplayerView;
  private testView!: TestRunnerView;

  private tabButtons!: Record<AppTab, HTMLButtonElement>;
  private panels!: Record<AppTab, HTMLElement>;

  private guideModal!: HTMLElement;
  private deleteModal!: HTMLElement;
  private lastFocusedElement: Element | null = null;
  private isRunningTests = false;

  constructor(root: HTMLElement, engine: WorldEngine) {
    this.root = root;
    this.engine = engine;
  }

  mount(): void {
    this.root.innerHTML = `
      <div class="app-shell">
        <nav class="top-nav" aria-label="Điều hướng hệ thống">
          <div class="brand-lockup">
            <span class="brand-crest" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 36 36" fill="none">
                <path d="M18 3L21.5 14.5L33 18L21.5 21.5L18 33L14.5 21.5L3 18L14.5 14.5L18 3Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
              </svg>
            </span>
            <span class="brand-title">WIZARDING LEGACY</span>
          </div>
          <div class="tab-bar" role="tablist">
            <button type="button" id="tab-portal" class="tab-btn" role="tab" aria-selected="true" aria-controls="panel-portal">
              Cổng Kết Nối &amp; Trạng Thái
            </button>
            <button type="button" id="tab-chronicles1991" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-chronicles1991">
              Hogwarts 1991 (Chơi Ngay)
            </button>
            <button type="button" id="tab-creator" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-creator">
              Tạo Nhân Vật
            </button>
            <button type="button" id="tab-profile" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-profile">
              Hồ Sơ Phù Thủy
            </button>
            <button type="button" id="tab-world" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-world">
              Bản Đồ Thế Giới
            </button>
            <button type="button" id="tab-npc" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-npc">
              Xã Hội &amp; NPC
            </button>
            <button type="button" id="tab-relationship" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-relationship">
              Quan Hệ Xã Hội
            </button>
            <button type="button" id="tab-story" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-story">
              Sự Kiện &amp; Cốt Truyện
            </button>
            <button type="button" id="tab-living-world" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-living-world">
              Thế Giới Sống
            </button>
            <button type="button" id="tab-lore" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-lore">
              Tri Thức &amp; Lịch Sử
            </button>
            <button type="button" id="tab-destiny" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-destiny">
              Vận Mệnh &amp; Dòng Thời Gian
            </button>
            <button type="button" id="tab-past-lives" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-past-lives">
              Tiền Kiếp &amp; Di Sản
            </button>
            <button type="button" id="tab-multiplayer" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-multiplayer">
              Thế Giới Chung (Online)
            </button>
            <button type="button" id="tab-tests" class="tab-btn" role="tab" aria-selected="false" aria-controls="panel-tests">
              Kiểm Thử Mô Phỏng
            </button>
          </div>
        </nav>

        <main id="panel-portal" role="tabpanel" aria-labelledby="tab-portal">
          <div class="workspace-grid">
            <div id="portal-mount"></div>
            <div id="status-mount"></div>
          </div>
        </main>

        <section id="panel-chronicles1991" class="hidden" role="tabpanel" aria-labelledby="tab-chronicles1991">
          <div id="chronicles1991-mount"></div>
        </section>

        <section id="panel-creator" class="hidden" role="tabpanel" aria-labelledby="tab-creator">
          <div id="creator-mount"></div>
        </section>

        <section id="panel-profile" class="hidden" role="tabpanel" aria-labelledby="tab-profile">
          <div id="profile-mount"></div>
        </section>

        <section id="panel-world" class="hidden" role="tabpanel" aria-labelledby="tab-world">
          <div id="world-mount"></div>
        </section>

        <section id="panel-npc" class="hidden" role="tabpanel" aria-labelledby="tab-npc">
          <div id="npc-mount"></div>
        </section>

        <section id="panel-relationship" class="hidden" role="tabpanel" aria-labelledby="tab-relationship">
          <div id="relationship-mount"></div>
        </section>

        <section id="panel-story" class="hidden" role="tabpanel" aria-labelledby="tab-story">
          <div id="story-mount"></div>
        </section>

        <section id="panel-living-world" class="hidden" role="tabpanel" aria-labelledby="tab-living-world">
          <div id="living-world-mount"></div>
        </section>

        <section id="panel-lore" class="hidden" role="tabpanel" aria-labelledby="tab-lore">
          <div id="lore-mount"></div>
        </section>

        <section id="panel-destiny" class="hidden" role="tabpanel" aria-labelledby="tab-destiny">
          <div id="destiny-mount"></div>
        </section>

        <section id="panel-past-lives" class="hidden" role="tabpanel" aria-labelledby="tab-past-lives">
          <div id="past-lives-mount"></div>
        </section>

        <section id="panel-multiplayer" class="hidden" role="tabpanel" aria-labelledby="tab-multiplayer">
          <div id="multiplayer-mount"></div>
        </section>

        <section id="panel-tests" class="hidden" role="tabpanel" aria-labelledby="tab-tests">
          <div id="tests-mount"></div>
        </section>
      </div>

      <div id="guide-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="guide-modal-title">
        <div class="modal-dialog">
          <div class="modal-header">
            <h2 class="modal-title" id="guide-modal-title">Hướng dẫn lấy Gemini API Key</h2>
            <button type="button" id="close-guide-x" class="modal-close-btn" aria-label="Đóng hướng dẫn">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
          <ol class="guide-steps">
            <li class="guide-step">
              <div class="guide-step-title">BƯỚC 1</div>
              Truy cập Google AI Studio.
              <span class="guide-url">${GAME_CONFIG.GOOGLE_AI_STUDIO_KEY_URL}</span>
            </li>
            <li class="guide-step">
              <div class="guide-step-title">BƯỚC 2</div>
              Đăng nhập tài khoản Google.
            </li>
            <li class="guide-step">
              <div class="guide-step-title">BƯỚC 3</div>
              Chọn tạo API Key.
            </li>
            <li class="guide-step">
              <div class="guide-step-title">BƯỚC 4</div>
              Sao chép API Key.
            </li>
            <li class="guide-step">
              <div class="guide-step-title">BƯỚC 5</div>
              Quay lại WIZARDING LEGACY và dán API Key vào ô nhập.
            </li>
          </ol>
          <div class="modal-actions">
            <a
              href="${GAME_CONFIG.GOOGLE_AI_STUDIO_KEY_URL}"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-primary btn-sm"
            >Mở Google AI Studio trong tab mới</a>
            <button type="button" id="close-guide-btn" class="btn btn-ghost btn-sm">
              Đóng hướng dẫn
            </button>
          </div>
        </div>
      </div>

      <div id="delete-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="delete-modal-title">
        <div class="modal-dialog">
          <div class="modal-header">
            <h2 class="modal-title" id="delete-modal-title">Xác nhận xóa API Key</h2>
            <button type="button" id="close-delete-x" class="modal-close-btn" aria-label="Đóng hộp thoại">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
          <p style="color: var(--text-secondary); font-size: 0.92rem; margin-bottom: 18px;">
            Chìa khóa phép thuật đang lưu trên trình duyệt này sẽ bị xóa ngay lập tức. Bạn sẽ cần nhập lại API Key trong lần kết nối tiếp theo.
          </p>
          <div class="modal-actions horizontal">
            <button type="button" id="cancel-delete-btn" class="btn btn-ghost btn-sm">
              Hủy bỏ
            </button>
            <button type="button" id="confirm-delete-btn" class="btn btn-danger btn-sm">
              Xác nhận xóa
            </button>
          </div>
        </div>
      </div>
    `;

    this.tabButtons = {
      portal: this.root.querySelector('#tab-portal') as HTMLButtonElement,
      chronicles1991: this.root.querySelector('#tab-chronicles1991') as HTMLButtonElement,
      creator: this.root.querySelector('#tab-creator') as HTMLButtonElement,
      profile: this.root.querySelector('#tab-profile') as HTMLButtonElement,
      world: this.root.querySelector('#tab-world') as HTMLButtonElement,
      npc: this.root.querySelector('#tab-npc') as HTMLButtonElement,
      relationship: this.root.querySelector('#tab-relationship') as HTMLButtonElement,
      story: this.root.querySelector('#tab-story') as HTMLButtonElement,
      living_world: this.root.querySelector('#tab-living-world') as HTMLButtonElement,
      lore: this.root.querySelector('#tab-lore') as HTMLButtonElement,
      destiny: this.root.querySelector('#tab-destiny') as HTMLButtonElement,
      past_lives: this.root.querySelector('#tab-past-lives') as HTMLButtonElement,
      multiplayer: this.root.querySelector('#tab-multiplayer') as HTMLButtonElement,
      tests: this.root.querySelector('#tab-tests') as HTMLButtonElement,
    };

    this.panels = {
      portal: this.root.querySelector('#panel-portal') as HTMLElement,
      chronicles1991: this.root.querySelector('#panel-chronicles1991') as HTMLElement,
      creator: this.root.querySelector('#panel-creator') as HTMLElement,
      profile: this.root.querySelector('#panel-profile') as HTMLElement,
      world: this.root.querySelector('#panel-world') as HTMLElement,
      npc: this.root.querySelector('#panel-npc') as HTMLElement,
      relationship: this.root.querySelector('#panel-relationship') as HTMLElement,
      story: this.root.querySelector('#panel-story') as HTMLElement,
      living_world: this.root.querySelector('#panel-living-world') as HTMLElement,
      lore: this.root.querySelector('#panel-lore') as HTMLElement,
      destiny: this.root.querySelector('#panel-destiny') as HTMLElement,
      past_lives: this.root.querySelector('#panel-past-lives') as HTMLElement,
      multiplayer: this.root.querySelector('#panel-multiplayer') as HTMLElement,
      tests: this.root.querySelector('#panel-tests') as HTMLElement,
    };

    this.guideModal = this.root.querySelector('#guide-modal') as HTMLElement;
    this.deleteModal = this.root.querySelector('#delete-modal') as HTMLElement;

    const portalMount = this.root.querySelector('#portal-mount') as HTMLElement;
    const statusMount = this.root.querySelector('#status-mount') as HTMLElement;
    const chronicles1991Mount = this.root.querySelector('#chronicles1991-mount') as HTMLElement;
    const creatorMount = this.root.querySelector('#creator-mount') as HTMLElement;
    const profileMount = this.root.querySelector('#profile-mount') as HTMLElement;
    const worldMount = this.root.querySelector('#world-mount') as HTMLElement;
    const npcMount = this.root.querySelector('#npc-mount') as HTMLElement;
    const relationshipMount = this.root.querySelector('#relationship-mount') as HTMLElement;
    const storyMount = this.root.querySelector('#story-mount') as HTMLElement;
    const livingWorldMount = this.root.querySelector('#living-world-mount') as HTMLElement;
    const loreMount = this.root.querySelector('#lore-mount') as HTMLElement;
    const destinyMount = this.root.querySelector('#destiny-mount') as HTMLElement;
    const pastLivesMount = this.root.querySelector('#past-lives-mount') as HTMLElement;
    const multiplayerMount = this.root.querySelector('#multiplayer-mount') as HTMLElement;
    const testsMount = this.root.querySelector('#tests-mount') as HTMLElement;

    this.portalView = new PortalView(portalMount, {
      onConnectSubmit: async (rawKey) => {
        const res = await this.engine.connectWithApiKey(rawKey);
        if (res.ok) {
          this.portalView.clearInputSafely();
        }
      },
      onCancelConnect: () => {
        this.engine.cancelActiveConnection();
      },
      onOpenGuide: () => {
        const closeBtn = this.root.querySelector('#close-guide-btn') as HTMLElement;
        this.openModal(this.guideModal, closeBtn);
      },
      onRequestDeleteKey: () => {
        if (!this.engine.getSnapshot().hasSavedKey) {
          return;
        }
        const cancelBtn = this.root.querySelector('#cancel-delete-btn') as HTMLElement;
        this.openModal(this.deleteModal, cancelBtn);
      },
      onOpenHallOfPastLives: () => {
        this.hallModal.openHall({
          store: this.hallStore,
          onChanged: () => this.portalView.updateHallCount(this.hallStore.count()),
        });
      },
    });

    this.statusView = new StatusDashboardView(statusMount, {
      onClearCache: () => {
        this.engine.clearAICache();
      },
    });

    this.chronicles1991View = new Chronicles1991View(chronicles1991Mount, this.engine);

    this.creatorView = new CharacterCreatorView(creatorMount, this.engine, {
      onCharacterCreated: async (character) => {
        await this.engine.ensureCharacterProgression(character);
        const pid = this.engine.dataManager.getActivePlayerId();
        await this.engine.worldManager.ensureCharacterWorldState(pid, character);
        await this.profileView.refreshList(character.identity.characterId);
        this.switchTab('profile');
      },
      onExitToRoster: () => {
        void this.profileView.refreshList();
        this.switchTab('profile');
      },
    });

    this.profileView = new CharacterProfileView(profileMount, this.engine, {
      onStartNewCharacter: () => {
        void this.creatorView.loadInitialDraft();
        this.switchTab('creator');
      },
      onOpenPastLives: (characterId) => {
        void this.pastLivesView.refreshView(characterId);
        this.switchTab('past_lives');
      },
    });

    this.worldMapView = new WorldMapView(worldMount, this.engine, {
      onNavigateToCreator: () => {
        void this.creatorView.loadInitialDraft();
        this.switchTab('creator');
      },
    });

    this.npcView = new NPCSystemView(npcMount, this.engine, {
      onNavigateToCreator: () => {
        void this.creatorView.loadInitialDraft();
        this.switchTab('creator');
      },
    });

    this.relationshipView = new RelationshipView(relationshipMount, this.engine, {
      onNavigateToCreator: () => {
        void this.creatorView.loadInitialDraft();
        this.switchTab('creator');
      },
    });

    this.storyEventView = new StoryEventView(storyMount, this.engine, {
      onNavigateToCreator: () => {
        void this.creatorView.loadInitialDraft();
        this.switchTab('creator');
      },
    });

    this.livingWorldView = new LivingWorldView(livingWorldMount, this.engine, {
      onNavigateToCreator: () => {
        void this.creatorView.loadInitialDraft();
        this.switchTab('creator');
      },
    });

    this.loreView = new LoreView(loreMount, this.engine, {
      onNavigateToCreator: () => {
        void this.creatorView.loadInitialDraft();
        this.switchTab('creator');
      },
    });

    this.destinyTimelineView = new DestinyTimelineView(destinyMount, this.engine, {
      onNavigateToCreator: () => {
        void this.creatorView.loadInitialDraft();
        this.switchTab('creator');
      },
    });

    this.pastLivesView = new PastLivesView(pastLivesMount, this.engine, {
      onNavigateToCreator: () => {
        void this.creatorView.loadInitialDraft();
        this.switchTab('creator');
      },
    });

    this.multiplayerView = new MultiplayerView(multiplayerMount, this.engine, {
      onNavigateToCreator: () => {
        void this.creatorView.loadInitialDraft();
        this.switchTab('creator');
      },
    });

    this.testView = new TestRunnerView(testsMount, {
      onRunAllTests: () => {
        void this.handleRunAllTests();
      },
    });
    this.testView.renderResults([
      ...this.resilienceRunner.getInitialCases(),
      ...this.characterTestRunner.getInitialCases(),
      ...this.progressionTestRunner.getInitialCases(),
      ...this.worldMapTestRunner.getInitialCases(),
      ...this.npcTestRunner.getInitialCases(),
      ...this.relationshipTestRunner.getInitialCases(),
      ...this.storyEventTestRunner.getInitialCases(),
      ...this.livingWorldTestRunner.getInitialCases(),
      ...this.loreTestRunner.getInitialCases(),
      ...this.canonStoryTestRunner.getInitialCases(),
      ...this.destinyTimelineTestRunner.getInitialCases(),
      ...this.pastLivesTestRunner.getInitialCases(),
      ...this.chronicles1991TestRunner.getInitialCases(),
      ...this.hallOfPastLivesTestRunner.getInitialCases(),
      ...this.sortingHatTestRunner.getInitialCases(),
    ]);

    this.bindGlobalEvents();

    this.engine.subscribe((snapshot) => {
      this.portalView.render(snapshot);
      this.portalView.updateHallCount(this.hallStore.count());
      this.statusView.render(snapshot);
    });

    const initialSnap = this.engine.getSnapshot();
    this.portalView.render(initialSnap);
    this.portalView.updateHallCount(this.hallStore.count());
    this.statusView.render(initialSnap);

    // Tải bản nháp và danh sách nhân vật cục bộ (0 lượt gọi AI)
    void this.creatorView.loadInitialDraft();
    void this.profileView.refreshList();
    void this.chronicles1991View.refreshView();
  }

  private async handleRunAllTests(): Promise<void> {
    if (this.isRunningTests) {
      return;
    }
    this.isRunningTests = true;
    this.testView.setRunning(true);

    const charInitial = this.characterTestRunner.getInitialCases();
    const progInitial = this.progressionTestRunner.getInitialCases();
    const worldInitial = this.worldMapTestRunner.getInitialCases();
    const npcInitial = this.npcTestRunner.getInitialCases();
    const relInitial = this.relationshipTestRunner.getInitialCases();
    const storyInitial = this.storyEventTestRunner.getInitialCases();
    const livingInitial = this.livingWorldTestRunner.getInitialCases();
    const loreInitial = this.loreTestRunner.getInitialCases();
    const canonStoryInitial = this.canonStoryTestRunner.getInitialCases();
    const destinyInitial = this.destinyTimelineTestRunner.getInitialCases();
    const pastLivesInitial = this.pastLivesTestRunner.getInitialCases();
    const chronicles1991Initial = this.chronicles1991TestRunner.getInitialCases();
    const hallInitial = this.hallOfPastLivesTestRunner.getInitialCases();
    const sortingInitial = this.sortingHatTestRunner.getInitialCases();
    let latestResilience = this.resilienceRunner.getInitialCases();
    let latestChar = charInitial;
    let latestProg = progInitial;
    let latestWorld = worldInitial;
    let latestNpc = npcInitial;
    let latestRel = relInitial;
    let latestStory = storyInitial;
    let latestLiving = livingInitial;
    let latestLore = loreInitial;
    let latestCanon = canonStoryInitial;
    let latestDestiny = destinyInitial;
    let latestPastLives = pastLivesInitial;
    let latestC1991 = chronicles1991Initial;
    let latestHall = hallInitial;

    try {
      latestResilience = await this.resilienceRunner.runAll((progress) => {
        latestResilience = progress;
        this.testView.renderResults([...latestResilience, ...charInitial, ...progInitial, ...worldInitial, ...npcInitial, ...relInitial, ...storyInitial, ...livingInitial, ...loreInitial, ...canonStoryInitial, ...destinyInitial, ...pastLivesInitial, ...chronicles1991Initial, ...hallInitial, ...sortingInitial]);
      });

      latestChar = await this.characterTestRunner.runAll((progressChar) => {
        latestChar = progressChar;
        this.testView.renderResults([...latestResilience, ...latestChar, ...progInitial, ...worldInitial, ...npcInitial, ...relInitial, ...storyInitial, ...livingInitial, ...loreInitial, ...canonStoryInitial, ...destinyInitial, ...pastLivesInitial, ...chronicles1991Initial, ...hallInitial, ...sortingInitial]);
      });

      latestProg = await this.progressionTestRunner.runAll((progressProg) => {
        latestProg = progressProg;
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...worldInitial, ...npcInitial, ...relInitial, ...storyInitial, ...livingInitial, ...loreInitial, ...canonStoryInitial, ...destinyInitial, ...pastLivesInitial, ...chronicles1991Initial, ...hallInitial, ...sortingInitial]);
      });

      latestWorld = await this.worldMapTestRunner.runAll((progressWorld) => {
        latestWorld = progressWorld;
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...npcInitial, ...relInitial, ...storyInitial, ...livingInitial, ...loreInitial, ...canonStoryInitial, ...destinyInitial, ...pastLivesInitial, ...chronicles1991Initial, ...hallInitial, ...sortingInitial]);
      });

      latestNpc = await this.npcTestRunner.runAll((progressNpc) => {
        latestNpc = progressNpc;
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...latestNpc, ...relInitial, ...storyInitial, ...livingInitial, ...loreInitial, ...canonStoryInitial, ...destinyInitial, ...pastLivesInitial, ...chronicles1991Initial, ...hallInitial, ...sortingInitial]);
      });

      latestRel = await this.relationshipTestRunner.runAll((progressRel) => {
        latestRel = progressRel;
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...latestNpc, ...latestRel, ...storyInitial, ...livingInitial, ...loreInitial, ...canonStoryInitial, ...destinyInitial, ...pastLivesInitial, ...chronicles1991Initial, ...hallInitial, ...sortingInitial]);
      });

      latestStory = await this.storyEventTestRunner.runAll((progressStory) => {
        latestStory = progressStory;
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...latestNpc, ...latestRel, ...latestStory, ...livingInitial, ...loreInitial, ...canonStoryInitial, ...destinyInitial, ...pastLivesInitial, ...chronicles1991Initial, ...hallInitial, ...sortingInitial]);
      });

      latestLiving = await this.livingWorldTestRunner.runAll((progressLiving) => {
        latestLiving = progressLiving;
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...latestNpc, ...latestRel, ...latestStory, ...latestLiving, ...loreInitial, ...canonStoryInitial, ...destinyInitial, ...pastLivesInitial, ...chronicles1991Initial, ...hallInitial, ...sortingInitial]);
      });

      latestLore = await this.loreTestRunner.runAll((progressLore) => {
        latestLore = progressLore;
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...latestNpc, ...latestRel, ...latestStory, ...latestLiving, ...latestLore, ...canonStoryInitial, ...destinyInitial, ...pastLivesInitial, ...chronicles1991Initial, ...hallInitial, ...sortingInitial]);
      });

      latestCanon = await this.canonStoryTestRunner.runAll((progressCanon) => {
        latestCanon = progressCanon;
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...latestNpc, ...latestRel, ...latestStory, ...latestLiving, ...latestLore, ...latestCanon, ...destinyInitial, ...pastLivesInitial, ...chronicles1991Initial, ...hallInitial, ...sortingInitial]);
      });

      latestDestiny = await this.destinyTimelineTestRunner.runAll((progressDestiny) => {
        latestDestiny = progressDestiny;
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...latestNpc, ...latestRel, ...latestStory, ...latestLiving, ...latestLore, ...latestCanon, ...latestDestiny, ...pastLivesInitial, ...chronicles1991Initial, ...hallInitial, ...sortingInitial]);
      });

      latestPastLives = await this.pastLivesTestRunner.runAll((progressPastLives) => {
        latestPastLives = progressPastLives;
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...latestNpc, ...latestRel, ...latestStory, ...latestLiving, ...latestLore, ...latestCanon, ...latestDestiny, ...latestPastLives, ...chronicles1991Initial, ...hallInitial, ...sortingInitial]);
      });

      latestC1991 = await this.chronicles1991TestRunner.runAll((progressC1991) => {
        latestC1991 = progressC1991;
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...latestNpc, ...latestRel, ...latestStory, ...latestLiving, ...latestLore, ...latestCanon, ...latestDestiny, ...latestPastLives, ...latestC1991, ...hallInitial, ...sortingInitial]);
      });

      latestHall = await this.hallOfPastLivesTestRunner.runAll((progressHall) => {
        latestHall = progressHall;
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...latestNpc, ...latestRel, ...latestStory, ...latestLiving, ...latestLore, ...latestCanon, ...latestDestiny, ...latestPastLives, ...latestC1991, ...latestHall, ...sortingInitial]);
      });

      const sortingResults = await this.sortingHatTestRunner.runAll((progressSorting) => {
        this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...latestNpc, ...latestRel, ...latestStory, ...latestLiving, ...latestLore, ...latestCanon, ...latestDestiny, ...latestPastLives, ...latestC1991, ...latestHall, ...progressSorting]);
      });

      this.testView.renderResults([...latestResilience, ...latestChar, ...latestProg, ...latestWorld, ...latestNpc, ...latestRel, ...latestStory, ...latestLiving, ...latestLore, ...latestCanon, ...latestDestiny, ...latestPastLives, ...latestC1991, ...latestHall, ...sortingResults]);
    } finally {
      this.isRunningTests = false;
      this.testView.setRunning(false);
    }
  }

  private bindGlobalEvents(): void {
    (Object.keys(this.tabButtons) as AppTab[]).forEach((tab) => {
      this.tabButtons[tab].addEventListener('click', () => {
        if (tab === 'portal') {
          this.portalView.updateHallCount(this.hallStore.count());
        }
        if (tab === 'chronicles1991') {
          void this.chronicles1991View.refreshView();
        }
        if (tab === 'profile') {
          void this.profileView.refreshList();
        }
        if (tab === 'npc') {
          void this.npcView.refreshView();
        }
        if (tab === 'relationship') {
          void this.relationshipView.refreshView();
        }
        if (tab === 'story') {
          void this.storyEventView.refreshView();
        }
        if (tab === 'living_world') {
          void this.livingWorldView.refreshView();
        }
        if (tab === 'lore') {
          void this.loreView.refreshView();
        }
        if (tab === 'destiny') {
          void this.destinyTimelineView.refreshView();
        }
        if (tab === 'past_lives') {
          void this.pastLivesView.refreshView();
        }
        if (tab === 'multiplayer') {
          void this.multiplayerView.refreshView();
        }
        if (tab === 'world') {
          void this.worldMapView.refreshWorldView();
        } else {
          this.worldMapView.destroy();
        }
        this.switchTab(tab);
      });
    });

    const closeGuideBtn = this.root.querySelector('#close-guide-btn') as HTMLButtonElement;
    const closeGuideX = this.root.querySelector('#close-guide-x') as HTMLButtonElement;
    closeGuideBtn.addEventListener('click', () => this.closeModal(this.guideModal));
    closeGuideX.addEventListener('click', () => this.closeModal(this.guideModal));
    this.guideModal.addEventListener('click', (e) => {
      if (e.target === this.guideModal) {
        this.closeModal(this.guideModal);
      }
    });

    const closeDeleteX = this.root.querySelector('#close-delete-x') as HTMLButtonElement;
    const cancelDeleteBtn = this.root.querySelector('#cancel-delete-btn') as HTMLButtonElement;
    const confirmDeleteBtn = this.root.querySelector('#confirm-delete-btn') as HTMLButtonElement;

    closeDeleteX.addEventListener('click', () => this.closeModal(this.deleteModal));
    cancelDeleteBtn.addEventListener('click', () => this.closeModal(this.deleteModal));
    confirmDeleteBtn.addEventListener('click', () => {
      const result = this.engine.deleteSavedApiKey();
      this.closeModal(this.deleteModal);
      if (result.ok) {
        this.portalView.clearInputSafely();
      }
    });
    this.deleteModal.addEventListener('click', (e) => {
      if (e.target === this.deleteModal) {
        this.closeModal(this.deleteModal);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!this.guideModal.classList.contains('hidden')) {
          this.closeModal(this.guideModal);
        } else if (!this.deleteModal.classList.contains('hidden')) {
          this.closeModal(this.deleteModal);
        }
      }
    });
  }

  private switchTab(activeTab: AppTab): void {
    (Object.keys(this.tabButtons) as AppTab[]).forEach((tab) => {
      const isSelected = tab === activeTab;
      this.tabButtons[tab].setAttribute('aria-selected', isSelected ? 'true' : 'false');
      this.panels[tab].classList.toggle('hidden', !isSelected);
    });
  }

  private openModal(modalEl: HTMLElement, focusTarget?: HTMLElement): void {
    this.lastFocusedElement = document.activeElement;
    modalEl.classList.remove('hidden');
    focusTarget?.focus();
  }

  private closeModal(modalEl: HTMLElement): void {
    modalEl.classList.add('hidden');
    if (this.lastFocusedElement instanceof HTMLElement) {
      this.lastFocusedElement.focus();
    }
    this.lastFocusedElement = null;
  }
}
