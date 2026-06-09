/**
 * お買い物メモ - アプリケーション・ロジック (北欧モダン・自動同期版)
 */

// ==========================================================================
// 1. アプリケーション状態 (State)
// ==========================================================================
let memoItems = [];
let currentFilter = 'all';
let groupId = null;
let isSyncing = false;
let syncIntervalId = null;

// 「よく買うもの」の初期リスト
const DEFAULT_CHIPS = ['牛乳', '卵', 'パン', 'トイレットペーパー', 'ゴミ袋', 'ティッシュ', '納豆', '豆腐', 'バナナ', '洗剤'];
let quickAddChips = [...DEFAULT_CHIPS];

// ==========================================================================
// 2. DOM要素の取得
// ==========================================================================
const memoForm = document.getElementById('memo-form');
const itemNameInput = document.getElementById('item-name');
const memoListElement = document.getElementById('memo-list');
const emptyStateElement = document.getElementById('empty-state');
const quickAddChipsElement = document.getElementById('quick-add-chips');

// 同期コントロール
const syncIndicator = document.getElementById('sync-indicator');
const syncText = document.getElementById('sync-text');
const btnSync = document.getElementById('btn-sync');
const syncIconSvg = document.getElementById('sync-icon-svg');
const btnShareLink = document.getElementById('btn-share-link');
const toastElement = document.getElementById('toast');

// フィルター・一括操作
const filterTabs = document.querySelectorAll('.filter-tab');
const clearCompletedBtn = document.getElementById('btn-clear-completed');

// ==========================================================================
// 3. アプリ初期化 (Initialization)
// ==========================================================================
document.addEventListener('DOMContentLoaded', async () => {
    // 1. グループID（同期用の部屋ID）の初期設定
    await initGroupConfig();

    // 2. クイック追加チップの読み込み
    loadChips();

    // 3. ローカルの仮データを読み込み（サーバー接続が完了するまでの表示用）
    loadLocalFallback();
    render();

    // 4. イベントリスナーの設定
    setupEventListeners();

    // 5. サーバーから最新データを取得
    await syncFromServer();

    // 6. 定期自動同期（10秒おきに最新データを取り込む）
    startAutoSync();
});

// グループ設定（同期IDの設定）
async function initGroupConfig() {
    const urlParams = new URLSearchParams(window.location.search);
    let urlGroup = urlParams.get('group');

    if (urlGroup) {
        // パートナーからの招待リンクを踏んでアクセスした場合
        groupId = urlGroup.trim();
        localStorage.setItem('kaimono_group_id', groupId);
        
        // URLパラメータをクリアしてきれいなURLにする (ブックマーク対策)
        const cleanUrl = window.location.origin + window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
    } else {
        // 通常アクセス：ローカルストレージを確認
        groupId = localStorage.getItem('kaimono_group_id');
    }

    // グループIDが一切存在しない場合：新しくオンラインの保存部屋を作成
    if (!groupId) {
        setSyncStatus('syncing', '接続を作成中...');
        try {
            // KVdb.ioのAPIへPOSTすると、新しい一意のバケットID（bkt_xxxx）が返ってきます
            const response = await fetch('https://kvdb.io/', { method: 'POST' });
            if (response.ok) {
                const newId = await response.text();
                groupId = newId.trim();
                localStorage.setItem('kaimono_group_id', groupId);
                console.log('Created new sync group:', groupId);
            }
        } catch (e) {
            console.error('Failed to create online sync bucket, running in offline mode', e);
        }
    }
}

// ==========================================================================
// 4. 同期・APIロジック (Sync / API)
// ==========================================================================

// サーバーからデータを取得して同期
async function syncFromServer() {
    if (!groupId || isSyncing) return;
    
    isSyncing = true;
    btnSync.classList.add('syncing-rotate');
    setSyncStatus('syncing', '同期中...');

    try {
        // KVdb.ioから買い物リストを取得 (キー名: items)
        const response = await fetch(`https://kvdb.io/${groupId}/items`);
        
        if (response.ok) {
            const data = await response.json();
            
            // サーバーと中身が異なる場合のみ再描画 (チラつき防止)
            const serverJson = JSON.stringify(data || []);
            const localJson = JSON.stringify(memoItems);
            
            if (serverJson !== localJson) {
                memoItems = data || [];
                saveLocalFallback();
                render();
            }
            setSyncStatus('online', '同期中');
        } else if (response.status === 404) {
            // まだサーバー側にキーが存在しない初期状態
            setSyncStatus('online', '同期中');
        } else {
            throw new Error(`Server returned status: ${response.status}`);
        }
    } catch (e) {
        console.warn('Sync failed:', e);
        setSyncStatus('offline', 'ローカル保存中');
    } finally {
        isSyncing = false;
        btnSync.classList.remove('syncing-rotate');
    }
}

// サーバーへデータを書き込み
async function syncToServer() {
    if (!groupId) return;

    setSyncStatus('syncing', '送信中...');
    try {
        const response = await fetch(`https://kvdb.io/${groupId}/items`, {
            method: 'POST',
            body: JSON.stringify(memoItems)
        });
        
        if (response.ok) {
            setSyncStatus('online', '同期中');
        } else {
            throw new Error('Write failed');
        }
    } catch (e) {
        console.warn('Failed to send data to server:', e);
        setSyncStatus('offline', 'ローカル保存中 (未送信)');
    }
}

// 定期自動同期の開始
function startAutoSync() {
    if (syncIntervalId) clearInterval(syncIntervalId);
    // 10秒おきにサーバーの最新データを取得
    syncIntervalId = setInterval(syncFromServer, 10000);
}

// 接続ステータス表示の更新
function setSyncStatus(status, text) {
    syncIndicator.className = 'sync-indicator';
    syncIndicator.classList.add(status);
    syncText.textContent = text;
}

// オフライン用のローカル保存
function saveLocalFallback() {
    localStorage.setItem('kaimono_local_items', JSON.stringify(memoItems));
}

function loadLocalFallback() {
    const stored = localStorage.getItem('kaimono_local_items');
    if (stored) {
        try {
            memoItems = JSON.parse(stored);
        } catch (e) {
            memoItems = [];
        }
    }
}

// ==========================================================================
// 5. イベントハンドラー & 操作ロジック (Event Handlers)
// ==========================================================================
function setupEventListeners() {
    // フォーム送信
    memoForm.addEventListener('submit', handleAddItem);

    // 手動同期ボタン
    btnSync.addEventListener('click', async () => {
        await syncFromServer();
    });

    // パートナー共有ボタン
    btnShareLink.addEventListener('click', handleCopyShareLink);

    // フィルタータブ切り替え
    filterTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            filterTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            currentFilter = tab.dataset.filter;
            render();
        });
    });

    // 購入済みの削除
    clearCompletedBtn.addEventListener('click', handleClearCompleted);
}

// アイテムの追加
async function handleAddItem(e) {
    if (e) e.preventDefault();

    const name = itemNameInput.value.trim();
    if (!name) return;

    const newItem = {
        id: 'item-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9),
        text: name,
        completed: false,
        createdAt: Date.now()
    };

    memoItems.push(newItem);
    saveLocalFallback();
    render();

    itemNameInput.value = '';
    itemNameInput.focus();

    // サーバーへ送信
    await syncToServer();
}

// クイック追加（よく買うものチップをタップ）
async function handleQuickAdd(name) {
    const newItem = {
        id: 'item-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9),
        text: name,
        completed: false,
        createdAt: Date.now()
    };

    memoItems.push(newItem);
    saveLocalFallback();
    render();

    await syncToServer();
}

// チェックボックスの切り替え
async function toggleItemComplete(id) {
    const item = memoItems.find(item => item.id === id);
    if (item) {
        item.completed = !item.completed;
        
        // 完了状態になった時、履歴チップに追加する
        if (item.completed) {
            addChipToHistory(item.text);
        }
        
        saveLocalFallback();
        render();
        await syncToServer();
    }
}

// 個別アイテムの削除
async function deleteItem(id, element) {
    element.classList.add('removing');

    // アニメーション完了後に状態更新
    element.addEventListener('animationend', async () => {
        const item = memoItems.find(i => i.id === id);
        if (item) {
            // 削除されたアイテムも履歴チップに加える
            addChipToHistory(item.text);
        }

        memoItems = memoItems.filter(item => item.id !== id);
        saveLocalFallback();
        render();
        await syncToServer();
    }, { once: true });
}

// 購入済みのアイテムを一括削除
async function handleClearCompleted() {
    const completedCount = memoItems.filter(item => item.completed).length;
    if (completedCount === 0) return;

    if (confirm(`購入済みの ${completedCount} 件のメモを消去しますか？`)) {
        const completedElements = memoListElement.querySelectorAll('.memo-item.completed');
        
        if (completedElements.length === 0) {
            memoItems = memoItems.filter(item => !item.completed);
            saveLocalFallback();
            render();
            await syncToServer();
            return;
        }

        let animatedCount = 0;
        completedElements.forEach(el => {
            el.classList.add('removing');
            el.addEventListener('animationend', async () => {
                animatedCount++;
                if (animatedCount === completedElements.length) {
                    memoItems = memoItems.filter(item => !item.completed);
                    saveLocalFallback();
                    render();
                    await syncToServer();
                }
            }, { once: true });
        });
    }
}

// 共有用URLのコピーとトースト通知
function handleCopyShareLink() {
    if (!groupId) {
        alert('同期グループIDがまだ生成されていません。通信状況を確認してください。');
        return;
    }

    const shareUrl = `${window.location.origin}${window.location.pathname}?group=${groupId}`;

    // クリップボードにコピー
    navigator.clipboard.writeText(shareUrl)
        .then(() => {
            // トースト通知を表示
            toastElement.classList.add('show');
            setTimeout(() => {
                toastElement.classList.remove('show');
            }, 2000);
        })
        .catch(err => {
            console.error('Copy failed:', err);
            // 代替手段としてプロンプト表示
            prompt('以下のURLをコピーしてパートナーに送信してください：', shareUrl);
        });
}

// ==========================================================================
// 6. 「よく買うもの」チップの履歴管理 (Chips History)
// ==========================================================================
function loadChips() {
    const stored = localStorage.getItem('kaimono_chips');
    if (stored) {
        try {
            quickAddChips = JSON.parse(stored);
        } catch (e) {
            quickAddChips = [...DEFAULT_CHIPS];
        }
    } else {
        quickAddChips = [...DEFAULT_CHIPS];
        saveChips();
    }
}

function saveChips() {
    localStorage.setItem('kaimono_chips', JSON.stringify(quickAddChips));
}

// 履歴に新しいチップを追加 (最大12個に制限)
function addChipToHistory(name) {
    const cleanName = name.trim();
    if (!cleanName) return;

    // すでにチップ一覧にある場合は先頭に移動させる
    quickAddChips = quickAddChips.filter(c => c !== cleanName);
    quickAddChips.unshift(cleanName);

    // 最大12個まで保持
    if (quickAddChips.length > 12) {
        quickAddChips = quickAddChips.slice(0, 12);
    }

    saveChips();
    renderChips();
}

// チップリストの描画
function renderChips() {
    quickAddChipsElement.innerHTML = '';
    quickAddChips.forEach(name => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'chip';
        button.textContent = name;
        button.addEventListener('click', () => handleQuickAdd(name));
        quickAddChipsElement.appendChild(button);
    });
}

// ==========================================================================
// 7. 描画・HTML生成 (Rendering)
// ==========================================================================
function render() {
    // 1. リストのフィルタリング
    let filteredItems = memoItems;
    if (currentFilter === 'pending') {
        filteredItems = memoItems.filter(item => !item.completed);
    } else if (currentFilter === 'purchased') {
        filteredItems = memoItems.filter(item => item.completed);
    }

    // 新しく追加された順（降順）にソート
    filteredItems.sort((a, b) => b.createdAt - a.createdAt);

    // 2. DOMの構築
    memoListElement.innerHTML = '';

    if (filteredItems.length === 0) {
        emptyStateElement.style.display = 'flex';
        // 状態ごとの案内テキスト
        if (currentFilter === 'pending') {
            emptyStateElement.querySelector('.empty-title').textContent = '未購入のものはありません';
            emptyStateElement.querySelector('.empty-desc').textContent = 'すべて買い終わりました！新しいメモを上から追加できます。';
        } else if (currentFilter === 'purchased') {
            emptyStateElement.querySelector('.empty-title').textContent = '購入済みのメモはありません';
            emptyStateElement.querySelector('.empty-desc').textContent = '買い終わったものの左側をタップしてチェックしましょう。';
        } else {
            emptyStateElement.querySelector('.empty-title').textContent = '買い物メモは空っぽです';
            emptyStateElement.querySelector('.empty-desc').textContent = '上のフォームから追加するか、下の「よく買うもの」をタップしましょう！';
        }
    } else {
        emptyStateElement.style.display = 'none';

        filteredItems.forEach(item => {
            const li = createItemDOM(item);
            memoListElement.appendChild(li);
        });
    }

    // 3. よく買うものチップの描画
    renderChips();
}

// 各アイテムのDOMを生成
function createItemDOM(item) {
    const li = document.createElement('li');
    li.className = `memo-item ${item.completed ? 'completed' : ''}`;
    li.dataset.id = item.id;

    // チェックボックス
    const checkboxWrapper = document.createElement('div');
    checkboxWrapper.className = 'checkbox-wrapper';
    checkboxWrapper.addEventListener('click', () => toggleItemComplete(item.id));

    const checkboxCustom = document.createElement('div');
    checkboxCustom.className = 'checkbox-custom';
    checkboxCustom.innerHTML = `
        <svg viewBox="0 0 24 24">
            <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
    `;
    checkboxWrapper.appendChild(checkboxCustom);

    // 品名テキスト
    const itemText = document.createElement('span');
    itemText.className = 'item-text';
    itemText.textContent = item.text;

    // 削除ボタン
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn-delete';
    deleteBtn.title = 'メモを削除します';
    deleteBtn.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
        </svg>
    `;
    deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation(); // チェックボックス切り替えイベントの発火を防ぐ
        deleteItem(item.id, li);
    });

    li.appendChild(checkboxWrapper);
    li.appendChild(itemText);
    li.appendChild(deleteBtn);

    return li;
}
