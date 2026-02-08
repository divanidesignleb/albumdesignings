
        // ==================== FIREBASE CONFIGURATION ====================
        const firebaseConfig = {
            apiKey: "AIzaSyDMD5gNiKgkzprwpQ0SzCHrSFbhtRhHp-M",
            authDomain: "album-designing.firebaseapp.com",
            projectId: "album-designing",
            storageBucket: "album-designing.firebasestorage.app",
            messagingSenderId: "750545952625",
            appId: "1:750545952625:web:652a72510b1c28992e20d0",
            measurementId: "G-F8X0Z5TKKM"
        };

        // Initialize Firebase
        firebase.initializeApp(firebaseConfig);
        const auth = firebase.auth();
        const db = firebase.firestore();

        // Enable offline persistence (CRITICAL for free plan optimization)
        // Note: In Firebase v9+ compat SDK, persistence is enabled by default.
        // We configure cache settings for optimization.
        try {
            db.settings({
                cacheSizeBytes: firebase.firestore.CACHE_SIZE_UNLIMITED,
                merge: true
            });
            console.log("Firestore cache settings configured");
        } catch (err) {
            console.log("Firestore settings error:", err.message);
        }

        // ==================== GLOBAL STATE ====================
        let currentUser = null;
        let currentUserData = null;
        let tempUploads = [];
        let tempProfilePhoto = null;
        let adminEmails = ['srhack@gmail.com', 'admin@admin.com', 'srhack@admin.com'];

        // Memory cache for free plan optimization (10 minute cache - longer to reduce reads)
        const cache = {
            photographers: [],
            printingLabs: [],
            bookings: [],
            printOrders: [],
            lastFetch: { photographers: 0, printingLabs: 0, bookings: 0, printOrders: 0 }
        };
        const CACHE_DURATION = 600000; // 10 minutes - longer cache to reduce Firebase reads

        // Real-time listeners references
        let listeners = {
            photographers: null,
            printingLabs: null,
            bookings: null,
            printOrders: null
        };

        // ==================== UTILITY FUNCTIONS ====================
        function isAdmin(email) {
            return adminEmails.includes(email?.toLowerCase()) || email?.toLowerCase().includes('srhack');
        }

        function showToast(msg, type = 'info') {
            const container = document.getElementById('toastContainer');
            const toast = document.createElement('div');
            toast.className = 'toast';
            const icon = type === 'success' ? 'check-circle' : type === 'error' ? 'exclamation-circle' : 'info-circle';
            const color = type === 'success' ? '#00d26a' : type === 'error' ? '#ff2e4d' : '#ffb700';
            toast.innerHTML = `<i class="fas fa-${icon}" style="color: ${color}; font-size: 20px;"></i><span>${msg}</span>`;
            container.appendChild(toast);
            setTimeout(() => toast.classList.add('show'), 100);
            setTimeout(() => toast.remove(), 3000);
        }

        function renderAlphabetFilter(activeLetter, onClickFunction) {
            const alphabet = ['All', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];
            return `
                <div class="alphabet-filter" style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; margin-bottom: 30px; padding: 15px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.1); border-radius: 16px;">
                    ${alphabet.map(letter => `
                        <button onclick="${onClickFunction}('${letter}')" 
                            style="
                                background: ${activeLetter === letter ? 'linear-gradient(135deg, var(--primary-red), var(--dark-red))' : 'rgba(255,255,255,0.05)'}; 
                                color: ${activeLetter === letter ? 'white' : 'rgba(255,255,255,0.7)'}; 
                                border: 1px solid ${activeLetter === letter ? 'var(--primary-red)' : 'rgba(255,255,255,0.1)'};
                                width: 32px; height: 32px; border-radius: 50%; cursor: pointer; font-size: 13px; font-weight: 600; display: flex; align-items: center; justify-content: center; transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
                                box-shadow: ${activeLetter === letter ? '0 4px 10px rgba(255, 46, 77, 0.4)' : 'none'};
                            "
                            onmouseover="this.style.transform='scale(1.1)'; this.style.borderColor='var(--primary-red)'; this.style.color='white';"
                            onmouseout="this.style.transform='scale(1)'; if('${activeLetter}' !== '${letter}') { this.style.borderColor='rgba(255,255,255,0.1)'; this.style.color='rgba(255,255,255,0.7)'; }"
                        >
                            ${letter}
                        </button>
                    `).join('')}
                </div>
            `;
        }

        // Optimized data fetch with caching and offline support
        async function getCachedData(collectionName, forceRefresh = false) {
            const now = Date.now();

            // Return from memory cache if valid
            if (!forceRefresh && cache[collectionName].length > 0 &&
                (now - cache.lastFetch[collectionName]) < CACHE_DURATION) {
                console.log(`Using memory cache for ${collectionName}`);
                return cache[collectionName];
            }

            try {
                // Try cache first, then server
                const snapshot = await db.collection(collectionName).get({ source: 'cache' });
                let data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

                // If cache miss or forced refresh, get from server
                if (data.length === 0 || forceRefresh) {
                    const serverSnapshot = await db.collection(collectionName).get();
                    data = serverSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                }

                // Update cache
                cache[collectionName] = data;
                cache.lastFetch[collectionName] = now;
                return data;
            } catch (error) {
                console.error(`Error fetching ${collectionName}:`, error);
                return cache[collectionName] || [];
            }
        }

        // Setup realtime listeners for public data
        function setupPublicListeners() {
            // Only setup if not already listening
            if (!listeners.photographers) {
                listeners.photographers = db.collection('photographers')
                    .onSnapshot((snapshot) => {
                        cache.photographers = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                        cache.lastFetch.photographers = Date.now();
                        // If admin is viewing, refresh their view
                        if (currentUserData?.role === 'admin' && document.getElementById('admin-overview')) {
                            loadAdminDashboard();
                        }
                    }, err => console.log("Listener error:", err));
            }

            if (!listeners.printingLabs) {
                listeners.printingLabs = db.collection('printingLabs')
                    .onSnapshot((snapshot) => {
                        cache.printingLabs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                        cache.lastFetch.printingLabs = Date.now();
                        if (currentUserData?.role === 'admin' && document.getElementById('admin-overview')) {
                            loadAdminDashboard();
                        }
                    }, err => console.log("Listener error:", err));
            }

            // Realtime listeners for bookings and orders (Admin only)
            if (currentUser && isAdmin(currentUser.email)) {
                if (!listeners.bookings) {
                    listeners.bookings = db.collection('bookings')
                        .onSnapshot((snapshot) => {
                            cache.bookings = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                            cache.lastFetch.bookings = Date.now();
                            if (document.getElementById('admin-overview')) loadAdminDashboard();
                        });
                }
                if (!listeners.printOrders) {
                    listeners.printOrders = db.collection('printOrders')
                        .onSnapshot((snapshot) => {
                            cache.printOrders = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                            cache.lastFetch.printOrders = Date.now();
                            if (document.getElementById('admin-overview')) loadAdminDashboard();
                        });
                }
            }
        }

        // Cleanup listeners
        function cleanupListeners() {
            Object.values(listeners).forEach(unsub => { if (unsub) unsub(); });
            listeners = { photographers: null, printingLabs: null, bookings: null, printOrders: null };
        }

        // ==================== AUTHENTICATION ====================
        auth.onAuthStateChanged(async (user) => {
            if (user) {
                currentUser = user;

                // Fetch all data
                await Promise.all([
                    getCachedData('photographers'),
                    getCachedData('printingLabs'),
                    getCachedData('bookings'),
                    getCachedData('printOrders')
                ]);

                // Check role
                if (isAdmin(user.email)) {
                    currentUserData = { role: 'admin', email: user.email, name: user.displayName || 'Admin', uid: user.uid };
                    loadAdminDashboard();
                } else {
                    const p = cache.photographers.find(x => x.email === user.email);
                    if (p) {
                        currentUserData = { ...p, role: 'photographer' };
                        loadPhotographerDashboard();
                    } else {
                        const lab = cache.printingLabs.find(x => x.email === user.email);
                        if (lab) {
                            currentUserData = { ...lab, role: 'printingLab' };
                            loadPrintingLabDashboard();
                        } else {
                            currentUserData = { email: user.email, role: 'user', name: user.displayName || user.email.split('@')[0], uid: user.uid };
                            loadWebsite();
                        }
                    }
                }
            } else {
                currentUser = null;
                currentUserData = null;
                setupPublicListeners();
                loadWebsite();
            }
        });

        async function logout() {
            try {
                cleanupListeners();
                await auth.signOut();
                showToast('Logged out successfully', 'success');
                loadWebsite();
            } catch (error) {
                showToast(error.message, 'error');
            }
        }

        function showLoginModal() {
            const modal = document.createElement('div');
            modal.className = 'modal-overlay';
            modal.style.display = 'flex';
            modal.innerHTML = `
                <div class="modal-content" style="max-width: 400px;">
                    <button class="close-modal" onclick="this.parentElement.parentElement.remove()">
                        <i class="fas fa-times"></i>
                    </button>
                    <div class="modal-scroll-area" style="padding: 40px 30px;">
                        <div class="modal-header">
                            <h2 class="modal-title">Welcome Back</h2>
                            <p class="modal-subtitle">Login to your account</p>
                        </div>
                        <form onsubmit="handleLogin(event)">
                            <div class="form-group">
                                <label class="form-label">Email</label>
                                <input type="email" class="form-control" id="loginEmail" required placeholder="admin@example.com">
                            </div>
                            <div class="form-group">
                                <label class="form-label">Password</label>
                                <input type="password" class="form-control" id="loginPassword" required placeholder="••••••••">
                            </div>
                            <button type="submit" class="btn btn-primary" style="width: 100%; margin-top: 10px;">
                                <i class="fas fa-sign-in-alt"></i> Login
                            </button>
                        </form>
                        <div style="text-align: center; margin-top: 25px; font-size: 13px; color: rgba(255,255,255,0.5);">
                            <p>Don't have an account? <a href="#" onclick="this.closest('.modal-overlay').remove(); showJoinTypeModal();" style="color: var(--primary-red); text-decoration: none; font-weight: 600;">Join Platform</a></p>
                        </div>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
        }

        async function handleLogin(e) {
            e.preventDefault();
            const email = document.getElementById('loginEmail').value;
            const pass = document.getElementById('loginPassword').value;
            try {
                await auth.signInWithEmailAndPassword(email, pass);
                document.querySelector('.modal-overlay').remove();
                showToast('Login successful!', 'success');
            } catch (error) {
                showToast(error.message, 'error');
            }
        }

        function toggleUserMenu() {
            if (currentUserData?.role === 'photographer') loadPhotographerDashboard();
            else if (currentUserData?.role === 'printingLab') loadPrintingLabDashboard();
            else if (currentUserData?.role === 'admin') loadAdminDashboard();
        }

        // ==================== MAIN PAGES ====================
        async function loadWebsite() {
            // Only fetch public data if not authenticated
            // bookings and printOrders require authentication
            let photographers, printingLabs, bookings = [], printOrders = [];

            if (currentUser) {
                // User is authenticated - fetch all data
                [photographers, printingLabs, bookings, printOrders] = await Promise.all([
                    getCachedData('photographers'),
                    getCachedData('printingLabs'),
                    getCachedData('bookings'),
                    getCachedData('printOrders')
                ]);
            } else {
                // User is not authenticated - only fetch public data
                [photographers, printingLabs] = await Promise.all([
                    getCachedData('photographers'),
                    getCachedData('printingLabs')
                ]);
            }

            const sortedPhotographers = photographers
                .filter(p => p.approved === true)
                .sort((a, b) => (b.albums?.length || 0) - (a.albums?.length || 0))
                .slice(0, 6);

            document.getElementById('app').innerHTML = `
                <header id="mainHeader">
                    <div class="container header-container">
                        <a href="#" class="logo" onclick="loadWebsite()">
                            <img src="logo.png" alt="Album Designing" class="logo-image">
                            <div class="logo-text">
                                <span class="brand-name">Album Designing</span>
                                <span class="brand-tagline">Photography & Printing</span>
                            </div>
                        </a>
                        <ul class="nav-links">
                            <li><a href="#" onclick="loadWebsite()">Home</a></li>
                            <li><a href="#" onclick="loadPhotographersPage()">Designers</a></li>
                            <li><a href="#" onclick="loadPrintingLabsPage()">Printing Labs</a></li>
                            <li><a href="#" onclick="showJoinTypeModal()">Join Us</a></li>
                        </ul>
                        <div class="user-menu">
                            ${currentUser ? `
                                ${currentUserData?.role === 'photographer' ? `
                                    <button class="btn btn-secondary btn-sm" onclick="loadPhotographerDashboard()">
                                        <i class="fas fa-columns"></i> Dashboard
                                    </button>
                                ` : currentUserData?.role === 'printingLab' ? `
                                    <button class="btn btn-secondary btn-sm" onclick="loadPrintingLabDashboard()">
                                        <i class="fas fa-columns"></i> Dashboard
                                    </button>
                                ` : currentUserData?.role === 'admin' ? `
                                    <button class="btn btn-secondary btn-sm" onclick="loadAdminDashboard()">
                                        <i class="fas fa-crown"></i> Admin
                                    </button>
                                ` : ''}
                                <div class="user-avatar" onclick="toggleUserMenu()">
                                    ${currentUser.photoURL ? `<img src="${currentUser.photoURL}" alt="Profile">` : currentUser.email.charAt(0).toUpperCase()}
                                </div>
                                <button class="btn btn-secondary btn-sm" onclick="logout()">
                                    <i class="fas fa-sign-out-alt"></i>
                                </button>
                            ` : `
                                <button class="btn btn-secondary btn-sm" onclick="showLoginModal()">
                                    <i class="fas fa-sign-in-alt"></i> Login
                                </button>
                            `}
                        </div>
                    </div>
                </header>

                <section class="hero">
                    <div class="floating-elements">
                        <div class="floating-element"><i class="fas fa-camera"></i></div>
                        <div class="floating-element"><i class="fas fa-image"></i></div>
                        <div class="floating-element"><i class="fas fa-star"></i></div>
                        <div class="floating-element"><i class="fas fa-heart"></i></div>
                    </div>
                    <div class="container hero-content">
                        <div class="hero-badge animate-fade-in">
                            <i class="fas fa-star"></i> India's Biggest
                        </div>
                        <h1>Design & Printing Platform</h1>
                        <p class="hero-tagline">Discover top album designers and printing services all in one place.</p>
                        <div class="hero-buttons">
                            <button class="btn btn-primary btn-lg animate-glow" onclick="loadPhotographersPage()">
                                <i class="fas fa-search"></i> Explore Designers
                            </button>
                        </div>
                        <div class="hero-stats">
                            <div class="hero-stat">
                                <div class="hero-stat-value">${photographers.length}+</div>
                                <div class="hero-stat-label">Designers</div>
                            </div>
                            <div class="hero-stat">
                                <div class="hero-stat-value">${printingLabs.length}+</div>
                                <div class="hero-stat-label">Printing Labs</div>
                            </div>
                            <div class="hero-stat">
                                <div class="hero-stat-value">${bookings.length + printOrders.length}+</div>
                                <div class="hero-stat-label">Orders</div>
                            </div>
                        </div>
                    </div>
                </section>

                                
                <section class="section cta-section">
                    <div class="container cta-content">
                        <h2 class="cta-title scroll-reveal">Ready to Showcase Your Work?</h2>
                        <button class="btn btn-primary btn-lg animate-glow scroll-reveal" onclick="showJoinTypeModal()">
                            <i class="fas fa-rocket"></i> Get Started Now
                        </button>
                    </div>
                </section>

                <footer style="background: #050505; border-top: 1px solid var(--light-gray); padding: 60px 0 30px;">
                    <div class="container">
                        <div style="text-align: center; color: rgba(255,255,255,0.4); font-size: 14px;">
                            <p>&copy; 2024 Album Designing. All rights reserved.</p>
                        </div>
                    </div>
                </footer>
            `;
            setTimeout(initScrollAnimations, 100);
        }

        // Track current filter state for Designers page
        let currentDesignerFilter = 'all';
        let currentDesignerLetter = 'All';

        async function loadPhotographersPage(filter = currentDesignerFilter, letter = currentDesignerLetter) {
            currentDesignerFilter = filter;
            currentDesignerLetter = letter;

            const photographers = await getCachedData('photographers');
            let approved = photographers.filter(p => p.approved === true);

            // Filter by letter
            if (letter !== 'All') {
                approved = approved.filter(p => p.name.toUpperCase().startsWith(letter));
            }

            const premium = approved.filter(p => p.plan === 'premium');
            const standard = approved.filter(p => p.plan !== 'premium');

            // Determine which to show based on filter
            let displayPremium = filter === 'all' || filter === 'premium';
            let displayStandard = filter === 'all' || filter === 'standard';

            document.getElementById('app').innerHTML = `
                <header>
                    <div class="container header-container">
                        <a href="#" class="logo" onclick="loadWebsite()">
                            <img src="logo.png" alt="Album Designing" class="logo-image" style="border-radius: 12px;">
                            <div class="logo-text">
                                <span class="brand-name">Album Designing</span>
                                <span class="brand-tagline">Photography & Printing</span>
                            </div>
                        </a>
                        <ul class="nav-links">
                            <li><a href="#" onclick="loadWebsite()">Home</a></li>
                            <li><a href="#" onclick="loadPhotographersPage()">Designers</a></li>
                            <li><a href="#" onclick="loadPrintingLabsPage()">Printing Labs</a></li>
                        </ul>
                        <div class="user-menu">
                            ${currentUser ? `
                                <div class="user-avatar" onclick="toggleUserMenu()">${currentUser.email.charAt(0).toUpperCase()}</div>
                                <button class="btn btn-secondary btn-sm" onclick="logout()">Logout</button>
                            ` : `<button class="btn btn-secondary btn-sm" onclick="showLoginModal()">Login</button>`}
                        </div>
                    </div>
                </header>
                <section class="section" style="padding-top: 120px;">
                    <div class="container">
                        <div class="section-header">
                            <h2 class="section-title">Professional Designers</h2>
                            <p class="section-description">Choose from our curated list of premium and standard designers.</p>
                            
                            <!-- Alphabet Filter -->
                            ${renderAlphabetFilter(currentDesignerLetter, 'loadPhotographersByLetter')}
                            
                            <!-- Filter Toggle Buttons -->
                            <div style="display: flex; gap: 12px; justify-content: center; margin-top: 30px; flex-wrap: wrap;">
                                
                                <button onclick="loadPhotographersPage('premium')" class="designer-filter-btn ${filter === 'premium' ? 'active' : ''}" style="
                                    padding: 14px 28px;
                                    border-radius: 50px;
                                    font-size: 14px;
                                    font-weight: 600;
                                    cursor: pointer;
                                    transition: all 0.3s;
                                    display: flex;
                                    align-items: center;
                                    gap: 10px;
                                    border: 2px solid ${filter === 'premium' ? 'var(--accent-gold)' : 'rgba(255,215,0,0.3)'};
                                    background: ${filter === 'premium' ? 'linear-gradient(135deg, var(--accent-gold), #ff8c00)' : 'linear-gradient(135deg, rgba(255,215,0,0.1), rgba(255,165,0,0.05))'};
                                    color: ${filter === 'premium' ? 'black' : 'var(--accent-gold)'};
                                    box-shadow: ${filter === 'premium' ? '0 4px 20px rgba(255,215,0,0.4)' : 'none'};
                                ">
                                    <i class="fas fa-crown"></i>
                                    Premium
                                    <span style="background: ${filter === 'premium' ? 'rgba(0,0,0,0.2)' : 'rgba(255,215,0,0.15)'}; padding: 3px 10px; border-radius: 20px; font-size: 12px; color: ${filter === 'premium' ? 'black' : 'var(--accent-gold)'}; font-weight: 700;">${premium.length}</span>
                                </button>
                                
                                <button onclick="loadPhotographersPage('standard')" class="designer-filter-btn ${filter === 'standard' ? 'active' : ''}" style="
                                    padding: 14px 28px;
                                    border-radius: 50px;
                                    font-size: 14px;
                                    font-weight: 600;
                                    cursor: pointer;
                                    transition: all 0.3s;
                                    display: flex;
                                    align-items: center;
                                    gap: 10px;
                                    border: 2px solid ${filter === 'standard' ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.15)'};
                                    background: ${filter === 'standard' ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.03)'};
                                    color: ${filter === 'standard' ? 'white' : 'rgba(255,255,255,0.6)'};
                                    box-shadow: ${filter === 'standard' ? '0 4px 20px rgba(255,255,255,0.1)' : 'none'};
                                ">
                                    <i class="fas fa-user-circle"></i>
                                    Standard
                                    <span style="background: rgba(255,255,255,0.1); padding: 3px 10px; border-radius: 20px; font-size: 12px;">${standard.length}</span>
                                </button>
                            </div>
                        </div>
                        
                        ${displayPremium && premium.length > 0 ? `
                            <div style="margin-bottom: 60px; padding: 30px; background: linear-gradient(135deg, rgba(255,215,0,0.03), rgba(255,165,0,0.01)); border: 1px solid rgba(255,215,0,0.15); border-radius: 20px;">
                                <h3 style="font-size: 24px; margin-bottom: 30px; display: flex; align-items: center; gap: 10px; color: var(--accent-gold);">
                                    <i class="fas fa-crown"></i> Premium Designers
                                    <span style="font-size: 12px; background: var(--accent-gold); color: black; padding: 4px 10px; border-radius: 20px; font-weight: 800;">TOP RATED</span>
                                    <span style="font-size: 11px; background: rgba(0,210,106,0.15); color: var(--green); padding: 4px 10px; border-radius: 20px; font-weight: 600;">FREE TO JOIN</span>
                                </h3>
                                <div class="photographers-grid">
                                    ${renderPhotographerCards(premium)}
                                </div>
                            </div>
                        ` : ''}

                        ${displayStandard ? `
                        <div style="padding: 30px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.05); border-radius: 20px;">
                            <h3 style="font-size: 24px; margin-bottom: 30px; display: flex; align-items: center; gap: 10px; color: rgba(255,255,255,0.7);">
                                <i class="fas fa-user-circle"></i> Standard Designers
                                <span style="font-size: 11px; background: rgba(0,210,106,0.15); color: var(--green); padding: 4px 10px; border-radius: 20px; font-weight: 600;">FREE TO JOIN</span>
                            </h3>
                            <div class="photographers-grid">
                                ${standard.length > 0 ? renderPhotographerCards(standard) : '<p style="color: rgba(255,255,255,0.5); text-align: center; grid-column: 1/-1;">No standard designers available yet</p>'}
                            </div>
                        </div>
                        ` : ''}

                        ${filter === 'premium' && premium.length === 0 ? `
                            <div style="text-align: center; padding: 60px 20px; background: rgba(255,215,0,0.03); border: 1px solid rgba(255,215,0,0.1); border-radius: 20px;">
                                <i class="fas fa-crown" style="font-size: 48px; color: var(--accent-gold); margin-bottom: 20px;"></i>
                                <h3 style="color: var(--accent-gold); margin-bottom: 10px;">No Premium Designers Yet</h3>
                                <p style="color: rgba(255,255,255,0.5); margin-bottom: 20px;">Be the first to join as a Premium Designer!</p>
                                <button class="btn btn-primary" onclick="showJoinTypeModal()" style="background: linear-gradient(135deg, var(--accent-gold), #ff8c00); border-color: var(--accent-gold);">
                                    <i class="fas fa-crown"></i> Join as Premium
                                </button>
                            </div>
                        ` : ''}
                    </div>
                </section>
            `;
            // Helper for letter filtering
            window.loadPhotographersByLetter = (letter) => loadPhotographersPage(currentDesignerFilter, letter);

            let currentLabLetter = 'All';

            async function loadPrintingLabsPage(letter = currentLabLetter) {
                currentLabLetter = letter;

                let printingLabs = await getCachedData('printingLabs');

                // Filter by letter
                if (letter !== 'All') {
                    printingLabs = printingLabs.filter(l => l.name.toUpperCase().startsWith(letter));
                }

                document.getElementById('app').innerHTML = `
                <header>
                    <div class="container header-container">
                        <a href="#" class="logo" onclick="loadWebsite()">
                            <img src="logo.png" alt="Album Designing" class="logo-image" style="border-radius: 12px;">
                            <div class="logo-text">
                                <span class="brand-name">Album Designing</span>
                                <span class="brand-tagline">Photography & Printing</span>
                            </div>
                        </a>
                        <ul class="nav-links">
                            <li><a href="#" onclick="loadWebsite()">Home</a></li>
                            <li><a href="#" onclick="loadPhotographersPage()">Designers</a></li>
                            <li><a href="#" onclick="loadPrintingLabsPage()">Printing Labs</a></li>
                        </ul>
                        <div class="user-menu">
                            ${currentUser ? `
                                <div class="user-avatar" onclick="toggleUserMenu()">${currentUser.email.charAt(0).toUpperCase()}</div>
                                <button class="btn btn-secondary btn-sm" onclick="logout()">Logout</button>
                            ` : `<button class="btn btn-secondary btn-sm" onclick="showLoginModal()">Login</button>`}
                        </div>
                    </div>
                </header>
                <section class="section" style="padding-top: 120px;">
                    <div class="container">
                        <div class="section-header">
                            <h2 class="section-title">Professional Printing Labs</h2>
                            <!-- Alphabet Filter -->
                            ${renderAlphabetFilter(currentLabLetter, 'loadPrintingLabsPage')}
                        </div>
                        <div class="photographers-grid">
                            ${renderPrintingLabCards(printingLabs)}
                        </div>
                    </div>
                </section>
            `;
            }

            function renderPhotographerCards(photographers) {
                // Sort Alphabetically by Name
                const sorted = [...photographers].sort((a, b) => a.name.localeCompare(b.name));
                // Previously sorted by album count: const sorted = [...photographers].sort((a, b) => (b.albums?.length || 0) - (a.albums?.length || 0));
                if (sorted.length === 0) return '<p style="color: rgba(255,255,255,0.5); text-align: center; grid-column: 1/-1;">No designers available in this category</p>';

                return sorted.map((p, idx) => {
                    const isNew = (new Date() - new Date(p.joined?.toDate ? p.joined.toDate() : p.joined)) < 86400000 * 7;
                    return `
                <div class="photographer-card animate-slide-up" style="animation-delay: ${idx * 0.1}s; border-color: ${p.plan === 'premium' ? 'rgba(255, 215, 0, 0.3)' : 'var(--light-gray)'}">
                    ${p.plan === 'premium' ? '<div style="position: absolute; top: 15px; left: 15px; z-index: 10;"><span class="badge-premium"><i class="fas fa-crown"></i> PREMIUM</span></div>' : ''}
                    ${isNew ? `<div class="badge-new" style="${p.plan === 'premium' ? 'top: 45px;' : ''}">NEW</div>` : ''}
                    <div class="photographer-cover">
                        <img loading="lazy" src="${p.albums?.[0] || 'https://placehold.co/400x200/111111/333333?text=No+Image'}" alt="${p.name}">
                    </div>
                    <div class="photographer-header">
                        <div class="photographer-avatar-large" style="border-color: ${p.plan === 'premium' ? 'var(--accent-gold)' : 'var(--primary-red)'}">
                            ${p.profilePhoto ? `<img src="${p.profilePhoto}" alt="${p.name}">` : p.name.charAt(0)}
                        </div>
                        <div class="photographer-name">${p.name}</div>
                        <div class="photographer-specialty">${p.specialty}</div>
                    </div>
                    <div class="photographer-body">
                        <div class="photographer-stats">
                            <div class="stat"><div class="stat-value">${p.albums?.length || 0}</div><div class="stat-label">Albums</div></div>
                            <div class="stat"><div class="stat-value">${p.projects || '0'}</div><div class="stat-label">Projects</div></div>
                            <div class="stat"><div class="stat-value">${p.experience || 'New'}</div><div class="stat-label">Exp</div></div>
                        </div>
                        <div class="photographer-actions">
                            <button class="btn btn-secondary" onclick="viewProfile('${p.id}')" style="font-size: 12px;"><i class="fas fa-eye"></i> View</button>
                            <button class="btn btn-primary" onclick="openBookingModal('${p.id}')" style="font-size: 12px; ${p.plan === 'premium' ? 'background: linear-gradient(135deg, var(--accent-gold), #ffa500); border-color: var(--accent-gold); color: black;' : ''}"><i class="fas fa-calendar"></i> Book</button>
                        </div>
                    </div>
                </div>`;
                }).join('');
            }

            function renderPrintingLabCards(labs) {
                // Only show approved labs
                const approvedLabs = labs.filter(l => l.approved === true);
                // Sort Alphabetically by Name
                const sorted = [...approvedLabs].sort((a, b) => a.name.localeCompare(b.name));
                // Previously sorted by sample count: const sorted = [...approvedLabs].sort((a, b) => (b.samples?.length || 0) - (a.samples?.length || 0));
                if (sorted.length === 0) return '<p style="color: rgba(255,255,255,0.5); text-align: center; grid-column: 1/-1;">No printing labs available yet</p>';

                return sorted.map((lab, idx) => {
                    return `
                <div class="photographer-card animate-slide-up" style="animation-delay: ${idx * 0.1}s">
                    <div class="photographer-cover">
                        <img loading="lazy" src="${lab.samples?.[0] || 'https://placehold.co/400x200/111111/333333?text=No+Image'}" alt="${lab.name}">
                    </div>
                    <div class="photographer-header">
                        <div class="photographer-avatar-large" style="background: linear-gradient(135deg, var(--blue), #2980b9);">
                            ${lab.profilePhoto ? `<img src="${lab.profilePhoto}" alt="${lab.name}">` : lab.name.charAt(0)}
                        </div>
                        <div class="photographer-name">${lab.name}</div>
                        <div class="photographer-specialty">${lab.specialty || 'Album Printing'}</div>
                    </div>
                    <div class="photographer-body">
                        <div class="photographer-stats">
                            <div class="stat"><div class="stat-value">${lab.samples?.length || 0}</div><div class="stat-label">Samples</div></div>
                            <div class="stat"><div class="stat-value">${lab.orders || '0'}</div><div class="stat-label">Orders</div></div>
                            <div class="stat"><div class="stat-value">${lab.experience || 'New'}</div><div class="stat-label">Exp</div></div>
                        </div>
                        <div class="photographer-actions">
                            <button class="btn btn-secondary" onclick="viewPrintingLabProfile('${lab.id}')" style="font-size: 12px;"><i class="fas fa-eye"></i> View</button>
                            <button class="btn btn-info" onclick="openPrintOrderModal('${lab.id}')" style="font-size: 12px;"><i class="fas fa-shopping-cart"></i> Order</button>
                        </div>
                    </div>
                </div>`;
                }).join('');
            }

            // ==================== PROFILE VIEWING & GALLERY ====================

            // View Designer Profile with Professional Gallery
            function viewProfile(profileId) {
                const p = cache.photographers.find(x => x.id === profileId);
                if (!p) { showToast('Profile not found', 'error'); return; }

                const modal = document.createElement('div');
                modal.className = 'modal-overlay';
                modal.style.display = 'flex';
                modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
                modal.innerHTML = `
                <div class="modal-content" style="max-width: 900px; max-height: 90vh;">
                    <button class="close-modal" onclick="this.parentElement.parentElement.remove()"><i class="fas fa-times"></i></button>
                    <div class="modal-scroll-area" style="padding: 0;">
                        <!-- Profile Header with Cover -->
                        <div style="position: relative; height: 180px; background: linear-gradient(135deg, ${p.plan === 'premium' ? 'rgba(255,215,0,0.2), rgba(255,165,0,0.1)' : 'var(--primary-red), #ff6b6b'}); overflow: hidden;">
                            <div style="position: absolute; inset: 0; background: url('${p.albums?.[0] || ''}') center/cover; opacity: 0.3;"></div>
                            ${p.plan === 'premium' ? '<div style="position: absolute; top: 20px; right: 20px;"><span class="badge-premium" style="font-size: 14px; padding: 8px 16px;"><i class="fas fa-crown"></i> PREMIUM DESIGNER</span></div>' : ''}
                        </div>
                        
                        <!-- Profile Info -->
                        <div style="padding: 0 30px 30px; margin-top: -60px; position: relative;">
                            <div style="display: flex; gap: 20px; align-items: flex-end; margin-bottom: 25px;">
                                <div style="width: 120px; height: 120px; border-radius: 50%; overflow: hidden; border: 4px solid ${p.plan === 'premium' ? 'var(--accent-gold)' : 'var(--primary-red)'}; background: #111; flex-shrink: 0;">
                                    ${p.profilePhoto ? `<img src="${p.profilePhoto}" style="width: 100%; height: 100%; object-fit: cover;">` : `<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-size: 48px; font-weight: 700; background: linear-gradient(135deg, var(--primary-red), var(--accent-gold)); color: white;">${p.name.charAt(0)}</div>`}
                                </div>
                                <div style="flex: 1; padding-bottom: 10px;">
                                    <h2 style="margin: 0 0 5px 0; font-size: 28px;">${p.name}</h2>
                                    <p style="margin: 0; color: ${p.plan === 'premium' ? 'var(--accent-gold)' : 'var(--primary-red)'}; font-size: 15px;">${p.specialty}</p>
                                    <div style="display: flex; gap: 15px; margin-top: 10px; color: rgba(255,255,255,0.5); font-size: 13px;">
                                        <span><i class="fas fa-briefcase" style="margin-right: 5px;"></i>${p.experience || 'New'}</span>
                                        <span><i class="fas fa-images" style="margin-right: 5px;"></i>${p.albums?.length || 0} Works</span>
                                        ${p.email ? `<span><i class="fas fa-envelope" style="margin-right: 5px;"></i>${p.email}</span>` : ''}
                                    </div>
                                </div>
                                <button class="btn btn-primary" onclick="this.closest('.modal-overlay').remove(); openBookingModal('${p.id}')" style="${p.plan === 'premium' ? 'background: linear-gradient(135deg, var(--accent-gold), #ff8c00); border-color: var(--accent-gold); color: black;' : ''}">
                                    <i class="fas fa-calendar-plus"></i> Book Now
                                </button>
                            </div>
                            
                            ${p.bio ? `<p style="color: rgba(255,255,255,0.7); font-size: 14px; line-height: 1.6; margin-bottom: 25px; padding: 15px; background: rgba(255,255,255,0.03); border-radius: 12px; border-left: 3px solid ${p.plan === 'premium' ? 'var(--accent-gold)' : 'var(--primary-red)'};">${p.bio}</p>` : ''}
                            
                            <!-- Stats -->
                            <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 15px; margin-bottom: 30px;">
                                <div style="text-align: center; padding: 15px; background: rgba(255,255,255,0.03); border-radius: 12px;">
                                    <div style="font-size: 24px; font-weight: 700; color: var(--primary-red);">${p.albums?.length || 0}</div>
                                    <div style="font-size: 11px; color: rgba(255,255,255,0.5); text-transform: uppercase;">Albums</div>
                                </div>
                                <div style="text-align: center; padding: 15px; background: rgba(255,255,255,0.03); border-radius: 12px;">
                                    <div style="font-size: 24px; font-weight: 700; color: var(--green);">${p.projects || 0}</div>
                                    <div style="font-size: 11px; color: rgba(255,255,255,0.5); text-transform: uppercase;">Projects</div>
                                </div>
                                <div style="text-align: center; padding: 15px; background: rgba(255,255,255,0.03); border-radius: 12px;">
                                    <div style="font-size: 24px; font-weight: 700; color: var(--accent-gold);">${p.experience || 'New'}</div>
                                    <div style="font-size: 11px; color: rgba(255,255,255,0.5); text-transform: uppercase;">Experience</div>
                                </div>
                                <div style="text-align: center; padding: 15px; background: rgba(255,255,255,0.03); border-radius: 12px;">
                                    <div style="font-size: 24px; font-weight: 700; color: var(--blue);">₹80</div>
                                    <div style="font-size: 11px; color: rgba(255,255,255,0.5); text-transform: uppercase;">Per Sheet</div>
                                </div>
                            </div>
                            
                            <!-- Gallery Section -->
                            <h3 style="font-size: 18px; margin-bottom: 20px; display: flex; align-items: center; gap: 10px;">
                                <i class="fas fa-images" style="color: ${p.plan === 'premium' ? 'var(--accent-gold)' : 'var(--primary-red)'};"></i>
                                Portfolio Gallery
                                <span style="font-size: 12px; background: rgba(255,255,255,0.1); padding: 4px 12px; border-radius: 20px;">${p.albums?.length || 0} photos</span>
                            </h3>
                            
                            ${p.albums && p.albums.length > 0 ? `
                                <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px;">
                                    ${p.albums.map((img, idx) => `
                                        <div onclick="openLightbox('${profileId}', ${idx}, 'photographer')" style="aspect-ratio: 1; border-radius: 12px; overflow: hidden; cursor: pointer; position: relative; transition: transform 0.3s;" onmouseover="this.style.transform='scale(1.03)'" onmouseout="this.style.transform='scale(1)'">
                                            <img src="${img}" style="width: 100%; height: 100%; object-fit: cover;">
                                            <div style="position: absolute; inset: 0; background: linear-gradient(transparent, rgba(0,0,0,0.5)); opacity: 0; transition: opacity 0.3s;" onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='0'">
                                                <i class="fas fa-search-plus" style="position: absolute; bottom: 10px; right: 10px; color: white; font-size: 16px;"></i>
                                            </div>
                                        </div>
                                    `).join('')}
                                </div>
                            ` : `
                                <div style="text-align: center; padding: 40px; background: rgba(255,255,255,0.02); border-radius: 12px; color: rgba(255,255,255,0.4);">
                                    <i class="fas fa-images" style="font-size: 48px; margin-bottom: 15px;"></i>
                                    <p>No portfolio images uploaded yet</p>
                                </div>
                            `}
                        </div>
                    </div>
                </div>
            `;
                document.body.appendChild(modal);
            }

            // View Printing Lab Profile with Professional Gallery
            function viewPrintingLabProfile(labId) {
                const lab = cache.printingLabs.find(x => x.id === labId);
                if (!lab) { showToast('Lab not found', 'error'); return; }

                const modal = document.createElement('div');
                modal.className = 'modal-overlay';
                modal.style.display = 'flex';
                modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
                modal.innerHTML = `
                <div class="modal-content" style="max-width: 900px; max-height: 90vh;">
                    <button class="close-modal" onclick="this.parentElement.parentElement.remove()"><i class="fas fa-times"></i></button>
                    <div class="modal-scroll-area" style="padding: 0;">
                        <!-- Lab Header with Cover -->
                        <div style="position: relative; height: 180px; background: linear-gradient(135deg, var(--blue), #2980b9); overflow: hidden;">
                            <div style="position: absolute; inset: 0; background: url('${lab.samples?.[0] || ''}') center/cover; opacity: 0.3;"></div>
                        </div>
                        
                        <!-- Lab Info -->
                        <div style="padding: 0 30px 30px; margin-top: -60px; position: relative;">
                            <div style="display: flex; gap: 20px; align-items: flex-end; margin-bottom: 25px;">
                                <div style="width: 120px; height: 120px; border-radius: 50%; overflow: hidden; border: 4px solid var(--blue); background: #111; flex-shrink: 0;">
                                    ${lab.profilePhoto ? `<img src="${lab.profilePhoto}" style="width: 100%; height: 100%; object-fit: cover;">` : `<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-size: 48px; font-weight: 700; background: linear-gradient(135deg, var(--blue), #2980b9); color: white;">${lab.name.charAt(0)}</div>`}
                                </div>
                                <div style="flex: 1; padding-bottom: 10px;">
                                    <h2 style="margin: 0 0 5px 0; font-size: 28px;">${lab.name}</h2>
                                    <p style="margin: 0; color: var(--blue); font-size: 15px;">${lab.specialty || 'Album Printing'}</p>
                                    <div style="display: flex; gap: 15px; margin-top: 10px; color: rgba(255,255,255,0.5); font-size: 13px;">
                                        <span><i class="fas fa-briefcase" style="margin-right: 5px;"></i>${lab.experience || 'New'}</span>
                                        <span><i class="fas fa-images" style="margin-right: 5px;"></i>${lab.samples?.length || 0} Samples</span>
                                        ${lab.email ? `<span><i class="fas fa-envelope" style="margin-right: 5px;"></i>${lab.email}</span>` : ''}
                                    </div>
                                </div>
                                <button class="btn btn-info" onclick="this.closest('.modal-overlay').remove(); openPrintOrderModal('${lab.id}')">
                                    <i class="fas fa-shopping-cart"></i> Order Now
                                </button>
                            </div>
                            
                            ${lab.bio ? `<p style="color: rgba(255,255,255,0.7); font-size: 14px; line-height: 1.6; margin-bottom: 25px; padding: 15px; background: rgba(255,255,255,0.03); border-radius: 12px; border-left: 3px solid var(--blue);">${lab.bio}</p>` : ''}
                            
                            <!-- Services -->
                            ${lab.services && lab.services.length > 0 ? `
                                <div style="margin-bottom: 25px;">
                                    <h4 style="font-size: 14px; color: rgba(255,255,255,0.6); margin-bottom: 12px;"><i class="fas fa-cogs" style="margin-right: 8px; color: var(--blue);"></i>Services Offered</h4>
                                    <div style="display: flex; flex-wrap: wrap; gap: 8px;">
                                        ${lab.services.map(s => `<span style="padding: 6px 14px; background: rgba(52,152,219,0.1); border: 1px solid rgba(52,152,219,0.3); border-radius: 20px; font-size: 12px; color: var(--blue);">${s}</span>`).join('')}
                                    </div>
                                </div>
                            ` : ''}
                            
                            <!-- Stats -->
                            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px; margin-bottom: 30px;">
                                <div style="text-align: center; padding: 15px; background: rgba(255,255,255,0.03); border-radius: 12px;">
                                    <div style="font-size: 24px; font-weight: 700; color: var(--blue);">${lab.samples?.length || 0}</div>
                                    <div style="font-size: 11px; color: rgba(255,255,255,0.5); text-transform: uppercase;">Samples</div>
                                </div>
                                <div style="text-align: center; padding: 15px; background: rgba(255,255,255,0.03); border-radius: 12px;">
                                    <div style="font-size: 24px; font-weight: 700; color: var(--green);">${lab.orders || 0}</div>
                                    <div style="font-size: 11px; color: rgba(255,255,255,0.5); text-transform: uppercase;">Orders</div>
                                </div>
                                <div style="text-align: center; padding: 15px; background: rgba(255,255,255,0.03); border-radius: 12px;">
                                    <div style="font-size: 24px; font-weight: 700; color: var(--accent-gold);">${lab.experience || 'New'}</div>
                                    <div style="font-size: 11px; color: rgba(255,255,255,0.5); text-transform: uppercase;">Experience</div>
                                </div>
                            </div>
                            
                            <!-- Gallery Section -->
                            <h3 style="font-size: 18px; margin-bottom: 20px; display: flex; align-items: center; gap: 10px;">
                                <i class="fas fa-images" style="color: var(--blue);"></i>
                                Sample Works
                                <span style="font-size: 12px; background: rgba(255,255,255,0.1); padding: 4px 12px; border-radius: 20px;">${lab.samples?.length || 0} photos</span>
                            </h3>
                            
                            ${lab.samples && lab.samples.length > 0 ? `
                                <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px;">
                                    ${lab.samples.map((img, idx) => `
                                        <div onclick="openLightbox('${labId}', ${idx}, 'printingLab')" style="aspect-ratio: 1; border-radius: 12px; overflow: hidden; cursor: pointer; position: relative; transition: transform 0.3s;" onmouseover="this.style.transform='scale(1.03)'" onmouseout="this.style.transform='scale(1)'">
                                            <img src="${img}" style="width: 100%; height: 100%; object-fit: cover;">
                                            <div style="position: absolute; inset: 0; background: linear-gradient(transparent, rgba(0,0,0,0.5)); opacity: 0; transition: opacity 0.3s;" onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='0'">
                                                <i class="fas fa-search-plus" style="position: absolute; bottom: 10px; right: 10px; color: white; font-size: 16px;"></i>
                                            </div>
                                        </div>
                                    `).join('')}
                                </div>
                            ` : `
                                <div style="text-align: center; padding: 40px; background: rgba(255,255,255,0.02); border-radius: 12px; color: rgba(255,255,255,0.4);">
                                    <i class="fas fa-images" style="font-size: 48px; margin-bottom: 15px;"></i>
                                    <p>No sample images uploaded yet</p>
                                </div>
                            `}
                        </div>
                    </div>
                </div>
            `;
                document.body.appendChild(modal);
            }

            // Lightbox Image Viewer
            function openLightbox(profileId, startIndex, type) {
                const profile = type === 'photographer'
                    ? cache.photographers.find(x => x.id === profileId)
                    : cache.printingLabs.find(x => x.id === profileId);

                if (!profile) return;

                const images = type === 'photographer' ? (profile.albums || []) : (profile.samples || []);
                if (images.length === 0) return;

                let currentIndex = startIndex;

                const lightbox = document.createElement('div');
                lightbox.id = 'lightbox';
                lightbox.style.cssText = 'position: fixed; inset: 0; background: rgba(0,0,0,0.95); z-index: 10000; display: flex; align-items: center; justify-content: center; animation: fade-in 0.3s ease;';
                lightbox.onclick = (e) => { if (e.target === lightbox) lightbox.remove(); };

                const updateImage = () => {
                    const img = lightbox.querySelector('.lightbox-image');
                    const counter = lightbox.querySelector('.lightbox-counter');
                    img.src = images[currentIndex];
                    counter.textContent = `${currentIndex + 1} / ${images.length}`;
                };

                lightbox.innerHTML = `
                <button onclick="this.parentElement.remove()" style="position: absolute; top: 20px; right: 20px; width: 50px; height: 50px; background: rgba(255,255,255,0.1); border: none; color: white; border-radius: 50%; cursor: pointer; font-size: 20px; z-index: 10; transition: background 0.3s;" onmouseover="this.style.background='rgba(255,255,255,0.2)'" onmouseout="this.style.background='rgba(255,255,255,0.1)'"><i class="fas fa-times"></i></button>
                
                ${images.length > 1 ? `
                    <button onclick="event.stopPropagation(); const idx = ${currentIndex} - 1; if(idx >= 0) { document.querySelector('.lightbox-image').src = '${images[currentIndex - 1] || images[0]}'; }" style="position: absolute; left: 20px; top: 50%; transform: translateY(-50%); width: 50px; height: 50px; background: rgba(255,255,255,0.1); border: none; color: white; border-radius: 50%; cursor: pointer; font-size: 20px; transition: background 0.3s;" onmouseover="this.style.background='rgba(255,255,255,0.2)'" onmouseout="this.style.background='rgba(255,255,255,0.1)'"><i class="fas fa-chevron-left"></i></button>
                    <button onclick="event.stopPropagation(); const idx = ${currentIndex} + 1; if(idx < ${images.length}) { document.querySelector('.lightbox-image').src = '${images[currentIndex + 1] || images[images.length - 1]}'; }" style="position: absolute; right: 20px; top: 50%; transform: translateY(-50%); width: 50px; height: 50px; background: rgba(255,255,255,0.1); border: none; color: white; border-radius: 50%; cursor: pointer; font-size: 20px; transition: background 0.3s;" onmouseover="this.style.background='rgba(255,255,255,0.2)'" onmouseout="this.style.background='rgba(255,255,255,0.1)'"><i class="fas fa-chevron-right"></i></button>
                ` : ''}
                
                <img class="lightbox-image" src="${images[currentIndex]}" style="max-width: 90%; max-height: 85vh; object-fit: contain; border-radius: 8px; box-shadow: 0 20px 60px rgba(0,0,0,0.5);">
                
                <div style="position: absolute; bottom: 20px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 20px;">
                    <span class="lightbox-counter" style="color: rgba(255,255,255,0.7); font-size: 14px;">${currentIndex + 1} / ${images.length}</span>
                    <span style="color: rgba(255,255,255,0.5);">|</span>
                    <span style="color: rgba(255,255,255,0.7); font-size: 14px;">${profile.name}</span>
                </div>
            `;

                document.body.appendChild(lightbox);

                // Keyboard navigation
                const handleKeydown = (e) => {
                    if (e.key === 'Escape') { lightbox.remove(); document.removeEventListener('keydown', handleKeydown); }
                    if (e.key === 'ArrowLeft' && currentIndex > 0) { currentIndex--; updateImage(); }
                    if (e.key === 'ArrowRight' && currentIndex < images.length - 1) { currentIndex++; updateImage(); }
                };
                document.addEventListener('keydown', handleKeydown);
            }

            // ==================== MODALS & FORMS ====================
            function showJoinTypeModal() {
                const modal = document.createElement('div');
                modal.className = 'modal-overlay';
                modal.style.display = 'flex';
                modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
                modal.innerHTML = `
                <div style="background: #111; border-radius: 20px; max-width: 500px; width: 95%; padding: 30px; border: 1px solid rgba(255,255,255,0.1); position: relative;">
                    <button onclick="this.parentElement.parentElement.remove()" style="position: absolute; top: 15px; right: 15px; width: 36px; height: 36px; background: rgba(255,255,255,0.1); border: none; color: white; border-radius: 50%; cursor: pointer;"><i class="fas fa-times"></i></button>
                    
                    <div style="text-align: center; margin-bottom: 25px;">
                        <h2 style="margin: 0 0 8px 0; font-size: 22px;">Join Our Platform</h2>
                        <p style="margin: 0; color: rgba(255,255,255,0.5); font-size: 14px;">Choose how you want to join</p>
                    </div>
                    
                    <div style="display: flex; flex-direction: column; gap: 12px;">
                        <!-- Premium Designer -->
                        <div onclick="this.closest('.modal-overlay').remove(); showJoinModal('premium');" style="display: flex; align-items: center; gap: 15px; padding: 18px; border: 2px solid rgba(255,215,0,0.3); background: rgba(255,215,0,0.05); border-radius: 14px; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.borderColor='var(--accent-gold)'; this.style.background='rgba(255,215,0,0.1)';" onmouseout="this.style.borderColor='rgba(255,215,0,0.3)'; this.style.background='rgba(255,215,0,0.05)';">
                            <div style="width: 48px; height: 48px; background: linear-gradient(135deg, var(--accent-gold), #ff8c00); border-radius: 12px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                                <i class="fas fa-crown" style="font-size: 20px; color: #000;"></i>
                            </div>
                            <div style="flex: 1;">
                                <div style="font-weight: 600; font-size: 15px; color: var(--accent-gold); margin-bottom: 3px;">Premium Designer </div>
                                <div style="font-size: 12px; color: rgba(255,255,255,0.5);">Top visibility, premium badge, priority bookings</div>
                            </div>
                            <i class="fas fa-chevron-right" style="color: var(--accent-gold);"></i>
                        </div>
                        
                        <!-- Standard Designer -->
                        <div onclick="this.closest('.modal-overlay').remove(); showJoinModal('standard');" style="display: flex; align-items: center; gap: 15px; padding: 18px; border: 2px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.02); border-radius: 14px; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.borderColor='rgba(255,255,255,0.3)'; this.style.background='rgba(255,255,255,0.05)';" onmouseout="this.style.borderColor='rgba(255,255,255,0.1)'; this.style.background='rgba(255,255,255,0.02)';">
                            <div style="width: 48px; height: 48px; background: rgba(255,255,255,0.1); border-radius: 12px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                                <i class="fas fa-palette" style="font-size: 20px; color: var(--primary-red);"></i>
                            </div>
                            <div style="flex: 1;">
                                <div style="font-weight: 600; font-size: 15px; margin-bottom: 3px;">Standard Designer </div>
                                <div style="font-size: 12px; color: rgba(255,255,255,0.5);">Basic profile, portfolio, receive bookings</div>
                            </div>
                            <i class="fas fa-chevron-right" style="color: rgba(255,255,255,0.3);"></i>
                        </div>
                        
                        <!-- Printing Lab -->
                        <div onclick="this.closest('.modal-overlay').remove(); showJoinPrintingLabModal();" style="display: flex; align-items: center; gap: 15px; padding: 18px; border: 2px solid rgba(52,152,219,0.3); background: rgba(52,152,219,0.05); border-radius: 14px; cursor: pointer; transition: all 0.2s;" onmouseover="this.style.borderColor='var(--blue)'; this.style.background='rgba(52,152,219,0.1)';" onmouseout="this.style.borderColor='rgba(52,152,219,0.3)'; this.style.background='rgba(52,152,219,0.05)';">
                            <div style="width: 48px; height: 48px; background: linear-gradient(135deg, var(--blue), #2980b9); border-radius: 12px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                                <i class="fas fa-print" style="font-size: 20px; color: white;"></i>
                            </div>
                            <div style="flex: 1;">
                                <div style="font-weight: 600; font-size: 15px; color: var(--blue); margin-bottom: 3px;">Printing Lab </div>
                                <div style="font-size: 12px; color: rgba(255,255,255,0.5);">Offer album printing, photo books & more</div>
                            </div>
                            <i class="fas fa-chevron-right" style="color: var(--blue);"></i>
                        </div>
                    </div>
                </div>
            `;
                document.body.appendChild(modal);
            }

            function selectJoinType(el, type) {
                document.querySelectorAll('.join-type-option').forEach(x => x.classList.remove('selected'));
                el.classList.add('selected');
            }

            function showJoinModal(planType = 'standard') {
                tempUploads = []; tempProfilePhoto = null;
                const isPremium = planType === 'premium';
                const modal = document.createElement('div');
                modal.className = 'modal-overlay';
                modal.style.display = 'flex';
                modal.innerHTML = `
                <div class="modal-content" style="max-width: 550px;">
                    <button class="close-modal" onclick="this.parentElement.parentElement.remove()"><i class="fas fa-times"></i></button>
                    <div class="modal-scroll-area">
                        <div class="modal-header">
                            ${isPremium ? `
                                <div style="display: flex; align-items: center; justify-content: center; gap: 10px; margin-bottom: 10px;">
                                    <div style="width: 50px; height: 50px; background: linear-gradient(135deg, var(--accent-gold), #ff8c00); border-radius: 50%; display: flex; align-items: center; justify-content: center;">
                                        <i class="fas fa-crown" style="font-size: 24px; color: black;"></i>
                                    </div>
                                </div>
                                <h2 class="modal-title" style="color: var(--accent-gold);">Join as Premium Designer</h2>
                                <p class="modal-subtitle">Create your premium designer profile <span style="background: rgba(0,210,106,0.15); color: var(--green); padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 700;">FREE</span></p>
                            ` : `
                                <h2 class="modal-title">Join as Standard Designer</h2>
                                <p class="modal-subtitle">Create your free designer profile</p>
                            `}
                        </div>
                        
                        ${isPremium ? `
                            <div style="background: linear-gradient(135deg, rgba(255,215,0,0.1), rgba(255,165,0,0.05)); border: 1px solid rgba(255,215,0,0.3); border-radius: 12px; padding: 15px; margin-bottom: 20px;">
                                <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 10px;">
                                    <i class="fas fa-gift" style="color: var(--accent-gold);"></i>
                                    <span style="color: var(--accent-gold); font-weight: 600;">Premium Benefits</span>
                                </div>
                                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; font-size: 12px; color: rgba(255,255,255,0.7);">
                                    <div><i class="fas fa-check" style="color: var(--accent-gold); margin-right: 6px;"></i> Premium Badge</div>
                                    <div><i class="fas fa-check" style="color: var(--accent-gold); margin-right: 6px;"></i> Top Search Results</div>
                                    <div><i class="fas fa-check" style="color: var(--accent-gold); margin-right: 6px;"></i> Priority Bookings</div>
                                    <div><i class="fas fa-check" style="color: var(--accent-gold); margin-right: 6px;"></i> Featured Homepage</div>
                                </div>
                            </div>
                        ` : ''}
                        
                        <form id="joinForm">
                            <div class="form-group">
                                <label class="form-label">Profile Photo</label>
                                <div class="profile-upload" id="profileUploadZone" onclick="document.getElementById('profileInput').click()" style="display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; ${isPremium ? 'border-color: rgba(255,215,0,0.3);' : ''}">
                                    <i class="fas fa-camera" style="font-size: 28px; color: ${isPremium ? 'var(--accent-gold)' : 'var(--primary-red)'}; margin-bottom: 8px;"></i>
                                    <small style="font-size: 12px; color: rgba(255,255,255,0.5);">Click to upload photo</small>
                                    <input type="file" id="profileInput" class="file-input" accept="image/*" onchange="handleProfileUpload(event)">
                                </div>
                                <div id="profilePhotoActions" style="display: none; margin-top: 10px; gap: 10px; justify-content: center;">
                                    <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('profileInput').click()">
                                        <i class="fas fa-edit"></i> Change Photo
                                    </button>
                                    <button type="button" class="btn btn-danger btn-sm" onclick="removeProfilePhoto()">
                                        <i class="fas fa-trash"></i> Remove Photo
                                    </button>
                                </div>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                                <div class="form-group">
                                    <label class="form-label">Full Name</label>
                                    <input type="text" class="form-control" id="joinName" required placeholder="John Doe">
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Phone</label>
                                    <input type="tel" class="form-control" id="joinPhone" required placeholder="+91 9876543210">
                                </div>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Email</label>
                                <input type="email" class="form-control" id="joinEmail" required placeholder="john@example.com" ${currentUser && !isAdmin(currentUser.email) ? `value="${currentUser.email}" readonly` : ''}>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                                <div class="form-group">
                                    <label class="form-label">Specialty</label>
                                    <select class="form-control" id="joinSpecialty">
                                        <option>Wedding Photography</option>
                                        <option>Fashion Photography</option>
                                        <option>Portrait Photography</option>
                                        <option>Event Photography</option>
                                        <option>Product Photography</option>
                                    </select>
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Experience</label>
                                    <input type="text" class="form-control" id="joinExp" placeholder="e.g., 5 Years">
                                </div>
                            </div>
                            ${!currentUser ? `<div class="form-group"><label class="form-label">Password</label><input type="password" class="form-control" id="joinPassword" required placeholder="Create password"></div>` : ''}
                            <div class="form-group">
                                <label class="form-label">Address</label>
                                <textarea class="form-control" id="joinBio" rows="2" placeholder="Your studio/work address..."></textarea>
                            </div>
                            <input type="hidden" id="joinPlan" value="${planType}">
                            <div class="form-group">
                                <label class="form-label">Portfolio Albums (Min 6 for visibility)</label>
                                <div class="upload-zone-compact" onclick="document.getElementById('joinUpload').click()" style="${isPremium ? 'border-color: rgba(255,215,0,0.3);' : ''}">
                                    <i class="fas fa-cloud-upload-alt" style="color: ${isPremium ? 'var(--accent-gold)' : 'var(--primary-red)'};"></i>
                                    <div style="font-size: 16px; font-weight: 600; margin-bottom: 6px;">Click to upload photos</div>
                                    <div style="font-size: 13px; color: rgba(255,255,255,0.5);">Max 4MB each • <span id="uploadCount" style="color: ${isPremium ? 'var(--accent-gold)' : 'var(--primary-red)'}; font-weight: 600;">0</span>/6 uploaded</div>
                                    <input type="file" id="joinUpload" class="file-input" multiple accept="image/*" onchange="handleJoinUpload(event)">
                                </div>
                                <div class="preview-grid" id="joinPreview"></div>
                            </div>
                        </form>
                    </div>
                    <div class="modal-footer">
                        ${isPremium ? `
                            <button type="button" class="btn btn-primary" onclick="completeJoin()" style="width: 100%; background: linear-gradient(135deg, var(--accent-gold), #ff8c00); border-color: var(--accent-gold);">
                                <i class="fas fa-crown"></i> Create Premium Profile
                            </button>
                        ` : `
                            <button type="button" class="btn btn-primary" onclick="completeJoin()" style="width: 100%;">
                                <i class="fas fa-user-plus"></i> Create Profile
                            </button>
                        `}
                        <p style="text-align: center; margin-top: 12px; font-size: 11px; color: rgba(255,255,255,0.4);">
                            Your profile will be visible after admin approval
                        </p>
                    </div>
                </div>
            `;
                document.body.appendChild(modal);
            }

            function showJoinPrintingLabModal() {
                tempUploads = []; tempProfilePhoto = null;
                const modal = document.createElement('div');
                modal.className = 'modal-overlay';
                modal.style.display = 'flex';
                modal.innerHTML = `
                <div class="modal-content" style="max-width: 550px;">
                    <button class="close-modal" onclick="this.parentElement.parentElement.remove()"><i class="fas fa-times"></i></button>
                    <div class="modal-scroll-area">
                        <div class="modal-header">
                            <h2 class="modal-title">Join as Printing Lab</h2>
                            <p class="modal-subtitle">Create your printing lab profile</p>
                        </div>
                        <form id="joinLabForm">
                            <div class="form-group">
                                <label class="form-label">Lab Logo/Photo</label>
                                <div class="profile-upload" id="profileUploadZone" onclick="document.getElementById('profileInput').click()" style="display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;">
                                    <i class="fas fa-print" style="font-size: 28px; color: var(--blue); margin-bottom: 8px;"></i>
                                    <small style="font-size: 12px; color: rgba(255,255,255,0.5);">Click to upload logo</small>
                                    <input type="file" id="profileInput" class="file-input" accept="image/*" onchange="handleProfileUpload(event)">
                                </div>
                                <div id="profilePhotoActions" style="display: none; margin-top: 10px; gap: 10px; justify-content: center;">
                                    <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('profileInput').click()">
                                        <i class="fas fa-edit"></i> Change Photo
                                    </button>
                                    <button type="button" class="btn btn-danger btn-sm" onclick="removeProfilePhoto()">
                                        <i class="fas fa-trash"></i> Remove Photo
                                    </button>
                                </div>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                                <div class="form-group">
                                    <label class="form-label">Lab Name</label>
                                    <input type="text" class="form-control" id="joinLabName" required placeholder="Premium Prints Ltd">
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Phone</label>
                                    <input type="tel" class="form-control" id="joinLabPhone" required placeholder="+91 9876543210">
                                </div>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Email</label>
                                <input type="email" class="form-control" id="joinLabEmail" required placeholder="lab@example.com" ${currentUser && !isAdmin(currentUser.email) ? `value="${currentUser.email}" readonly` : ''}>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                                <div class="form-group">
                                    <label class="form-label">Specialty</label>
                                    <select class="form-control" id="joinLabSpecialty">
                                        <option>Album Printing</option>
                                        <option>Photo Books</option>
                                        <option>Canvas Prints</option>
                                        <option>Large Format</option>
                                        <option>All Services</option>
                                    </select>
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Experience</label>
                                    <input type="text" class="form-control" id="joinLabExp" placeholder="e.g., 10 Years">
                                </div>
                            </div>
                            ${!currentUser ? `<div class="form-group"><label class="form-label">Password</label><input type="password" class="form-control" id="joinLabPassword" required placeholder="Create password"></div>` : ''}
                            <div class="form-group">
                                <label class="form-label">Services Offered (comma separated)</label>
                                <input type="text" class="form-control" id="joinLabServices" placeholder="Albums, Canvas, Photo Books...">
                            </div>
                            <div class="form-group">
                                <label class="form-label">Address</label>
                                <textarea class="form-control" id="joinLabBio" rows="2" placeholder="Tell us about your lab..."></textarea>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Sample Works (Min 6 for visibility)</label>
                                <div class="upload-zone-compact" onclick="document.getElementById('labUpload').click()">
                                    <i class="fas fa-cloud-upload-alt" style="color: var(--blue);"></i>
                                    <div style="font-size: 16px; font-weight: 600; margin-bottom: 6px;">Click to upload samples</div>
                                    <div style="font-size: 13px; color: rgba(255,255,255,0.5);">Max 4MB each • <span id="labUploadCount" style="color: var(--blue); font-weight: 600;">0</span>/6 uploaded</div>
                                    <input type="file" id="labUpload" class="file-input" multiple accept="image/*" onchange="handleLabUpload(event)">
                                </div>
                                <div class="preview-grid" id="labPreview"></div>
                            </div>
                        </form>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-info" onclick="completeJoinLab()" style="width: 100%;">
                            <i class="fas fa-print"></i> Create Lab Profile
                        </button>
                    </div>
                </div>
            `;
                document.body.appendChild(modal);
            }

            // Upload handlers
            function handleProfileUpload(e) {
                const file = e.target.files[0];
                if (!file) return;
                if (file.size > 4 * 1024 * 1024) { showToast('Image too large (max 4MB)', 'error'); return; }
                const reader = new FileReader();
                reader.onload = (event) => {
                    tempProfilePhoto = event.target.result;
                    const zone = document.getElementById('profileUploadZone');
                    zone.innerHTML = `<img src="${tempProfilePhoto}" style="width: 100%; height: 100%; object-fit: cover;"><input type="file" id="profileInput" class="file-input" accept="image/*" onchange="handleProfileUpload(event)">`;
                    zone.classList.add('has-image');
                    // Show add/remove buttons
                    const actions = document.getElementById('profilePhotoActions');
                    if (actions) {
                        actions.style.display = 'flex';
                    }
                    showToast('Profile photo added!', 'success');
                };
                reader.readAsDataURL(file);
            }

            function removeProfilePhoto() {
                tempProfilePhoto = null;
                const zone = document.getElementById('profileUploadZone');
                const isLab = document.getElementById('joinLabForm') !== null;
                zone.innerHTML = `
                <i class="fas fa-${isLab ? 'print' : 'camera'}" style="font-size: 28px; color: var(--${isLab ? 'blue' : 'primary-red'}); margin-bottom: 8px;"></i>
                <small style="font-size: 12px; color: rgba(255,255,255,0.5);">Click to upload ${isLab ? 'logo' : 'photo'}</small>
                <input type="file" id="profileInput" class="file-input" accept="image/*" onchange="handleProfileUpload(event)">
            `;
                zone.classList.remove('has-image');
                // Hide add/remove buttons
                const actions = document.getElementById('profilePhotoActions');
                if (actions) {
                    actions.style.display = 'none';
                }
                showToast('Profile photo removed', 'info');
            }

            function handleJoinUpload(e) {
                const files = Array.from(e.target.files);
                files.forEach(file => {
                    if (file.size > 4 * 1024 * 1024) { showToast(`${file.name} too large (max 4MB)`, 'error'); return; }
                    if (tempUploads.length >= 6) { showToast('Max 6 albums allowed', 'error'); return; }
                    const reader = new FileReader();
                    reader.onload = (e) => { tempUploads.push(e.target.result); updateJoinPreview(); };
                    reader.readAsDataURL(file);
                });
            }

            function handleLabUpload(e) {
                const files = Array.from(e.target.files);
                files.forEach(file => {
                    if (file.size > 4 * 1024 * 1024) { showToast(`${file.name} too large (max 4MB)`, 'error'); return; }
                    if (tempUploads.length >= 6) { showToast('Max 6 samples allowed', 'error'); return; }
                    const reader = new FileReader();
                    reader.onload = (e) => { tempUploads.push(e.target.result); updateLabPreview(); };
                    reader.readAsDataURL(file);
                });
            }

            function updateJoinPreview() {
                const grid = document.getElementById('joinPreview');
                const count = document.getElementById('uploadCount');
                if (!grid) return;
                grid.innerHTML = tempUploads.map((img, idx) => `
                <div class="preview-item">
                    <img src="${img}">
                    <button class="remove" onclick="tempUploads.splice(${idx}, 1); updateJoinPreview();">×</button>
                </div>
            `).join('');
                if (count) { count.textContent = tempUploads.length; if (tempUploads.length >= 6) count.style.color = 'var(--green)'; }
            }

            function updateLabPreview() {
                const grid = document.getElementById('labPreview');
                const count = document.getElementById('labUploadCount');
                if (!grid) return;
                grid.innerHTML = tempUploads.map((img, idx) => `
                <div class="preview-item">
                    <img src="${img}">
                    <button class="remove" onclick="tempUploads.splice(${idx}, 1); updateLabPreview();">×</button>
                </div>
            `).join('');
                if (count) { count.textContent = tempUploads.length; if (tempUploads.length >= 6) count.style.color = 'var(--green)'; }
            }

            function selectPlan(plan) {
                document.querySelectorAll('.plan-option').forEach(x => x.classList.remove('selected'));
                if (plan === 'premium') document.getElementById('planPremium').classList.add('selected');
                else document.getElementById('planStandard').classList.add('selected');
                document.getElementById('joinPlan').value = plan;
            }

            // ==================== FIREBASE WRITE OPERATIONS ====================

            // Email validation helper function
            function isValidEmail(email) {
                // Check for basic email format: text@text.text
                const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
                return emailRegex.test(email);
            }

            async function completeJoin() {
                const name = document.getElementById('joinName').value.trim();
                const email = document.getElementById('joinEmail').value.trim();
                const phone = document.getElementById('joinPhone').value.trim();
                const specialty = document.getElementById('joinSpecialty').value;
                const exp = document.getElementById('joinExp').value;
                const bio = document.getElementById('joinBio').value;
                const password = document.getElementById('joinPassword')?.value;

                if (!name || !email || !phone) { showToast('Fill all required fields', 'error'); return; }

                // Email validation
                if (!isValidEmail(email)) {
                    showToast('Please enter a valid email address (e.g., name@gmail.com)', 'error');
                    document.getElementById('joinEmail').style.borderColor = 'var(--primary-red)';
                    document.getElementById('joinEmail').focus();
                    return;
                }

                if (!tempProfilePhoto) { showToast('Please upload a profile photo', 'error'); return; }

                try {
                    let userId = currentUser ? currentUser.uid : null;
                    if (!currentUser && password) {
                        const userCredential = await auth.createUserWithEmailAndPassword(email, password);
                        currentUser = userCredential.user;
                        userId = currentUser.uid;
                    }

                    const plan = document.getElementById('joinPlan').value;
                    const newPhotographer = {
                        id: userId,
                        name, email, phone, specialty, plan,
                        experience: exp || 'New',
                        bio: bio || `${name} is a professional ${specialty.toLowerCase()} based in India.`,
                        profilePhoto: tempProfilePhoto,
                        albums: tempUploads,
                        approved: false, // Requires admin approval
                        projects: 0,
                        joined: firebase.firestore.FieldValue.serverTimestamp(),
                        earnings: 0,
                        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    };

                    await db.collection('photographers').doc(userId).set(newPhotographer);

                    // Update cache immediately
                    cache.photographers = cache.photographers.filter(p => p.id !== userId);
                    cache.photographers.push(newPhotographer);

                    currentUserData = { ...newPhotographer, role: 'photographer' };
                    document.querySelector('.modal-overlay').remove();
                    showToast(`Profile created with ${tempUploads.length} albums!`, 'success');
                    showToast('Your profile is pending admin approval', 'info');
                    loadPhotographerDashboard();
                } catch (error) {
                    showToast(error.message, 'error');
                }
            }

            async function completeJoinLab() {
                const name = document.getElementById('joinLabName').value.trim();
                const email = document.getElementById('joinLabEmail').value.trim();
                const phone = document.getElementById('joinLabPhone').value.trim();
                const specialty = document.getElementById('joinLabSpecialty').value;
                const exp = document.getElementById('joinLabExp').value;
                const services = document.getElementById('joinLabServices').value;
                const bio = document.getElementById('joinLabBio').value;
                const password = document.getElementById('joinLabPassword')?.value;

                if (!name || !email || !phone) { showToast('Fill all required fields', 'error'); return; }

                // Email validation
                if (!isValidEmail(email)) {
                    showToast('Please enter a valid email address (e.g., lab@gmail.com)', 'error');
                    document.getElementById('joinLabEmail').style.borderColor = 'var(--primary-red)';
                    document.getElementById('joinLabEmail').focus();
                    return;
                }

                if (!tempProfilePhoto) { showToast('Please upload a lab logo/photo', 'error'); return; }

                try {
                    let userId = currentUser ? currentUser.uid : null;
                    if (!currentUser && password) {
                        const userCredential = await auth.createUserWithEmailAndPassword(email, password);
                        currentUser = userCredential.user;
                        userId = currentUser.uid;
                    }

                    const servicesArray = services ? services.split(',').map(s => s.trim()) : [];
                    const newLab = {
                        id: userId, name, email, phone, specialty,
                        experience: exp || 'New',
                        services: servicesArray,
                        bio: bio || `${name} provides professional printing services.`,
                        profilePhoto: tempProfilePhoto,
                        samples: tempUploads,
                        approved: false, // Requires admin approval
                        orders: 0,
                        joined: firebase.firestore.FieldValue.serverTimestamp(),
                        earnings: 0,
                        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    };

                    await db.collection('printingLabs').doc(userId).set(newLab);

                    cache.printingLabs = cache.printingLabs.filter(l => l.id !== userId);
                    cache.printingLabs.push(newLab);

                    currentUserData = { ...newLab, role: 'printingLab' };
                    document.querySelector('.modal-overlay').remove();
                    showToast(`Lab profile created with ${tempUploads.length} samples!`, 'success');
                    showToast('Your profile is pending admin approval', 'info');
                    loadPrintingLabDashboard();
                } catch (error) {
                    showToast(error.message, 'error');
                }
            }

            // ==================== DASHBOARDS ====================
            async function loadPhotographerDashboard() {
                const p = cache.photographers.find(x => x.email === currentUser?.email);
                if (!p) { showToast('Please complete your profile first', 'info'); showJoinModal(); return; }

                const bookings = await getCachedData('bookings');
                const myBookings = bookings.filter(b => b.photographerId === p.id);
                const totalEarnings = myBookings.reduce((sum, b) => sum + (b.price || 0), 0);

                document.getElementById('app').innerHTML = `
                <div class="dashboard-container">
                    <aside class="sidebar">
                        <div class="sidebar-logo"><i class="fas fa-camera"></i> Dashboard</div>
                        <ul class="nav-menu">
                            <li class="nav-item"><a class="nav-link active"><i class="fas fa-images"></i> My Portfolio</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadPhotographersPage()"><i class="fas fa-globe"></i> View Public Profile</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadWebsite()"><i class="fas fa-home"></i> Back to Home</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="logout()"><i class="fas fa-sign-out-alt"></i> Logout</a></li>
                        </ul>
                    </aside>
                    <main class="main-content">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 30px;">
                            <h1 class="page-title" style="margin: 0;">My Dashboard</h1>
                            <button class="btn btn-secondary btn-sm" onclick="viewProfile('${p.id}')"><i class="fas fa-eye"></i> Preview Profile</button>
                        </div>
                        
                        <!-- Profile Header -->
                        <div style="background: linear-gradient(145deg, #111, #0a0a0a); padding: 30px; border-radius: 20px; border: 1px solid var(--light-gray); margin-bottom: 30px; display: flex; gap: 30px; align-items: center;">
                            <div style="position: relative;">
                                <div style="width: 100px; height: 100px; border-radius: 50%; overflow: hidden; border: 4px solid var(--primary-red);">
                                    <img src="${p.profilePhoto || 'https://via.placeholder.com/100'}" style="width: 100%; height: 100%; object-fit: cover;">
                                </div>
                                <button onclick="updateProfilePhoto()" style="position: absolute; bottom: 0; right: 0; width: 36px; height: 36px; background: var(--primary-red); border: none; border-radius: 50%; color: white; cursor: pointer;"><i class="fas fa-camera" style="font-size: 14px;"></i></button>
                            </div>
                            <div style="flex: 1;">
                                <h2 style="font-size: 28px; margin-bottom: 5px;">${p.name}</h2>
                                <p style="color: var(--primary-red); font-size: 15px;">${p.specialty}</p>
                            </div>
                            <div style="text-align: right;">
                                ${p.approved === true ? `
                                    <div style="background: rgba(0,210,106,0.15); color: var(--green); padding: 10px 20px; border-radius: 25px; font-size: 14px; font-weight: 600;">
                                        <i class="fas fa-check-circle"></i> Active
                                    </div>
                                ` : `
                                    <div style="background: rgba(255,193,7,0.15); color: #ffc107; padding: 10px 20px; border-radius: 25px; font-size: 14px; font-weight: 600;">
                                        <i class="fas fa-hourglass-half"></i> Pending Approval
                                    </div>
                                `}
                            </div>
                        </div>

                        <!-- Stats -->
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 20px; margin-bottom: 30px;">
                            <div style="text-align: center; padding: 25px; background: linear-gradient(145deg, #111, #0a0a0a); border-radius: 16px; border: 1px solid var(--light-gray);">
                                <div style="font-size: 36px; font-weight: 700; color: var(--primary-red);">${p.albums?.length || 0}</div>
                                <div style="font-size: 14px; color: rgba(255,255,255,0.5);">Total Albums</div>
                            </div>
                            <div style="text-align: center; padding: 25px; background: linear-gradient(145deg, #111, #0a0a0a); border-radius: 16px; border: 1px solid var(--light-gray);">
                                <div style="font-size: 36px; font-weight: 700; color: var(--green);">${myBookings.length}</div>
                                <div style="font-size: 14px; color: rgba(255,255,255,0.5);">Total Bookings</div>
                            </div>
                            <div style="text-align: center; padding: 25px; background: linear-gradient(145deg, #111, #0a0a0a); border-radius: 16px; border: 1px solid var(--light-gray);">
                                <div style="font-size: 36px; font-weight: 700; color: var(--accent-gold);">₹${totalEarnings.toLocaleString()}</div>
                                <div style="font-size: 14px; color: rgba(255,255,255,0.5);">Total Earnings</div>
                            </div>
                        </div>
                        
                        <!-- Albums Management -->
                        <div style="background: linear-gradient(145deg, #111, #0a0a0a); padding: 30px; border-radius: 20px; border: 1px solid var(--light-gray); margin-bottom: 30px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 25px;">
                                <h3 style="font-size: 22px;">My Albums</h3>
                                ${p.albums?.length < 6 ? `
                                <div class="upload-zone-compact" onclick="document.getElementById('dashUpload').click()" style="margin: 0; padding: 12px 24px; width: auto; display: flex; align-items: center; gap: 10px;">
                                    <i class="fas fa-plus" style="font-size: 18px; margin: 0;"></i>
                                    <span style="font-size: 14px; font-weight: 600;">Add Photos</span>
                                    <input type="file" id="dashUpload" class="file-input" multiple accept="image/*" onchange="handleDashboardUpload(event)">
                                </div>
                                ` : '<span style="color: var(--green); font-size: 14px;"><i class="fas fa-check-circle"></i> Maximum reached</span>'}
                            </div>
                            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 20px;">
                                ${p.albums?.length > 0 ? p.albums.map((img, idx) => `
                                    <div style="aspect-ratio: 1; border-radius: 12px; overflow: hidden; border: 2px solid var(--light-gray); position: relative;">
                                        <img src="${img}" style="width: 100%; height: 100%; object-fit: cover;">
                                        <button onclick="deleteAlbum(${idx})" style="position: absolute; top: 10px; right: 10px; width: 32px; height: 32px; background: rgba(255,46,77,0.9); border: none; color: white; border-radius: 50%; cursor: pointer;"><i class="fas fa-trash"></i></button>
                                    </div>
                                `).join('') : '<p style="color: rgba(255,255,255,0.5);">No albums yet. Upload your best work!</p>'}
                            </div>
                        </div>
                        
                        <!-- Recent Bookings -->
                        <h3 style="margin-bottom: 25px; font-size: 22px;"><i class="fas fa-calendar-check" style="color: var(--primary-red);"></i> Your Bookings</h3>
                        <div style="background: rgba(255,193,7,0.05); border: 1px solid rgba(255,193,7,0.2); border-radius: 12px; padding: 15px 20px; margin-bottom: 25px; display: flex; align-items: center; gap: 12px;">
                            <i class="fas fa-lock" style="color: #ffc107; font-size: 18px;"></i>
                            <div>
                                <p style="color: #ffc107; font-size: 14px; font-weight: 600; margin-bottom: 2px;">Privacy Protected</p>
                                <p style="color: rgba(255,255,255,0.5); font-size: 12px; margin: 0;">For privacy, only client's <strong>name</strong> and <strong>address</strong> are shown. Contact details sent via WhatsApp.</p>
                            </div>
                        </div>
                        <div style="display: grid; gap: 15px;">
                            ${myBookings.length === 0 ? '<p style="color: rgba(255,255,255,0.5);">No bookings yet.</p>' :
                        myBookings.slice().reverse().map(b => `
                                <div style="padding: 24px; background: linear-gradient(145deg, #111, #0a0a0a); border-radius: 16px; border: 1px solid var(--light-gray); position: relative; overflow: hidden;">
                                    ${b.status === 'confirmed' ? '<div style="position: absolute; top: 0; right: 0; background: var(--green); color: black; padding: 4px 12px; font-size: 10px; font-weight: 800;">BOOKED</div>' : '<div style="position: absolute; top: 0; right: 0; background: #ffc107; color: black; padding: 4px 12px; font-size: 10px; font-weight: 800;">NEW REQUEST</div>'}
                                    <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                                        <div style="flex: 1;">
                                            <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 12px;">
                                                <span style="background: rgba(255, 46, 77, 0.1); color: var(--primary-red); padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 700;">${b.service}</span>
                                                <span style="color: rgba(255,255,255,0.4); font-size: 12px;"><i class="fas fa-calendar" style="margin-right: 4px;"></i>${b.date}</span>
                                            </div>
                                            <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 12px;">
                                                <i class="fas fa-user" style="color: var(--primary-red);"></i>
                                                <h4 style="font-size: 18px; margin: 0; font-weight: 600;">${b.clientName}</h4>
                                            </div>
                                            <div style="display: flex; gap: 8px; align-items: flex-start; background: rgba(255,255,255,0.03); padding: 12px; border-radius: 8px;">
                                                <i class="fas fa-map-marker-alt" style="color: var(--primary-red); margin-top: 2px;"></i>
                                                <p style="color: rgba(255,255,255,0.7); font-size: 14px; line-height: 1.5; margin: 0;">${b.message || 'No address provided'}</p>
                                            </div>
                                        </div>
                                        <div style="text-align: right; min-width: 120px;">
                                            <div style="font-size: 22px; font-weight: 700; color: var(--green); margin-bottom: 10px;">₹${(b.price || 0).toLocaleString()}</div>
                                            <span class="status-badge ${b.status === 'confirmed' ? 'status-active' : 'status-pending'}">${b.status === 'confirmed' ? 'Booked' : 'Pending'}</span>
                                        </div>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </main>
                </div>
            `;
            }

            async function loadPrintingLabDashboard() {
                const lab = cache.printingLabs.find(x => x.email === currentUser?.email);
                if (!lab) { showToast('Please complete your lab profile first', 'info'); showJoinPrintingLabModal(); return; }

                const printOrders = await getCachedData('printOrders');
                const myOrders = printOrders.filter(o => o.labId === lab.id);
                const totalEarnings = myOrders.reduce((sum, o) => sum + (o.price || 0), 0);

                document.getElementById('app').innerHTML = `
                <div class="dashboard-container">
                    <aside class="sidebar">
                        <div class="sidebar-logo" style="color: var(--blue);"><i class="fas fa-print"></i> Lab Dashboard</div>
                        <ul class="nav-menu">
                            <li class="nav-item"><a class="nav-link active"><i class="fas fa-images"></i> My Samples</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadPrintingLabsPage()"><i class="fas fa-globe"></i> View Public Profile</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadWebsite()"><i class="fas fa-home"></i> Back to Home</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="logout()"><i class="fas fa-sign-out-alt"></i> Logout</a></li>
                        </ul>
                    </aside>
                    <main class="main-content">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 30px;">
                            <h1 class="page-title" style="margin: 0;">Lab Dashboard</h1>
                            <button class="btn btn-secondary btn-sm" onclick="viewPrintingLabProfile('${lab.id}')"><i class="fas fa-eye"></i> Preview Profile</button>
                        </div>
                        
                        <!-- Profile Header -->
                        <div style="background: linear-gradient(145deg, #111, #0a0a0a); padding: 30px; border-radius: 20px; border: 1px solid var(--light-gray); margin-bottom: 30px; display: flex; gap: 30px; align-items: center;">
                            <div style="position: relative;">
                                <div style="width: 100px; height: 100px; border-radius: 50%; overflow: hidden; border: 4px solid var(--blue);">
                                    <img src="${lab.profilePhoto || 'https://via.placeholder.com/100'}" style="width: 100%; height: 100%; object-fit: cover;">
                                </div>
                                <button onclick="updateLabProfilePhoto()" style="position: absolute; bottom: 0; right: 0; width: 36px; height: 36px; background: var(--blue); border: none; border-radius: 50%; color: white; cursor: pointer;"><i class="fas fa-camera" style="font-size: 14px;"></i></button>
                            </div>
                            <div style="flex: 1;">
                                <h2 style="font-size: 28px; margin-bottom: 5px;">${lab.name}</h2>
                                <p style="color: var(--blue); font-size: 15px;">${lab.specialty || 'Album Printing'}</p>
                            </div>
                            <div style="text-align: right;">
                                ${lab.approved === true ? `
                                    <div style="background: rgba(0,210,106,0.15); color: var(--green); padding: 10px 20px; border-radius: 25px; font-size: 14px; font-weight: 600;">
                                        <i class="fas fa-check-circle"></i> Active
                                    </div>
                                ` : `
                                    <div style="background: rgba(255,193,7,0.15); color: #ffc107; padding: 10px 20px; border-radius: 25px; font-size: 14px; font-weight: 600;">
                                        <i class="fas fa-hourglass-half"></i> Pending Approval
                                    </div>
                                `}
                            </div>
                        </div>

                        <!-- Stats -->
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 20px; margin-bottom: 30px;">
                            <div style="text-align: center; padding: 25px; background: linear-gradient(145deg, #111, #0a0a0a); border-radius: 16px; border: 1px solid var(--light-gray);">
                                <div style="font-size: 36px; font-weight: 700; color: var(--blue);">${lab.samples?.length || 0}</div>
                                <div style="font-size: 14px; color: rgba(255,255,255,0.5);">Total Samples</div>
                            </div>
                            <div style="text-align: center; padding: 25px; background: linear-gradient(145deg, #111, #0a0a0a); border-radius: 16px; border: 1px solid var(--light-gray);">
                                <div style="font-size: 36px; font-weight: 700; color: var(--green);">${myOrders.length}</div>
                                <div style="font-size: 14px; color: rgba(255,255,255,0.5);">Total Orders</div>
                            </div>
                            <div style="text-align: center; padding: 25px; background: linear-gradient(145deg, #111, #0a0a0a); border-radius: 16px; border: 1px solid var(--light-gray);">
                                <div style="font-size: 36px; font-weight: 700; color: var(--accent-gold);">₹${totalEarnings.toLocaleString()}</div>
                                <div style="font-size: 14px; color: rgba(255,255,255,0.5);">Total Earnings</div>
                            </div>
                        </div>
                        
                        <!-- Samples Management -->
                        <div style="background: linear-gradient(145deg, #111, #0a0a0a); padding: 30px; border-radius: 20px; border: 1px solid var(--light-gray); margin-bottom: 30px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 25px;">
                                <h3 style="font-size: 22px;">My Samples</h3>
                                ${lab.samples?.length < 6 ? `
                                <div class="upload-zone-compact" onclick="document.getElementById('labDashUpload').click()" style="margin: 0; padding: 12px 24px; width: auto; display: flex; align-items: center; gap: 10px;">
                                    <i class="fas fa-plus" style="font-size: 18px; margin: 0;"></i>
                                    <span style="font-size: 14px; font-weight: 600;">Add Samples</span>
                                    <input type="file" id="labDashUpload" class="file-input" multiple accept="image/*" onchange="handleLabDashboardUpload(event)">
                                </div>
                                ` : '<span style="color: var(--green); font-size: 14px;"><i class="fas fa-check-circle"></i> Maximum reached</span>'}
                            </div>
                            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 20px;">
                                ${lab.samples?.length > 0 ? lab.samples.map((img, idx) => `
                                    <div style="aspect-ratio: 1; border-radius: 12px; overflow: hidden; border: 2px solid var(--light-gray); position: relative;">
                                        <img src="${img}" style="width: 100%; height: 100%; object-fit: cover;">
                                        <button onclick="deleteLabSample(${idx})" style="position: absolute; top: 10px; right: 10px; width: 32px; height: 32px; background: rgba(255,46,77,0.9); border: none; color: white; border-radius: 50%; cursor: pointer;"><i class="fas fa-trash"></i></button>
                                    </div>
                                `).join('') : '<p style="color: rgba(255,255,255,0.5);">No samples yet.</p>'}
                            </div>
                        </div>

                        <!-- Recent Orders -->
                        <h3 style="margin-bottom: 25px; font-size: 22px;"><i class="fas fa-shopping-cart" style="color: var(--blue);"></i> Your Orders</h3>
                        <p style="color: rgba(255,255,255,0.5); margin-bottom: 20px; font-size: 13px;">For privacy reasons, only the client's name and address are shown. Check your WhatsApp for full details.</p>
                        <div style="display: grid; gap: 15px;">
                            ${myOrders.length === 0 ? '<p style="color: rgba(255,255,255,0.5);">No orders yet.</p>' :
                        myOrders.slice().reverse().map(o => `
                                <div style="padding: 24px; background: linear-gradient(145deg, #111, #0a0a0a); border-radius: 16px; border: 1px solid var(--light-gray); position: relative; overflow: hidden;">
                                    ${o.status === 'completed' ? '<div style="position: absolute; top: 0; right: 0; background: var(--green); color: black; padding: 4px 12px; font-size: 10px; font-weight: 800;">ORDERED</div>' : ''}
                                    <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                                        <div>
                                            <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 10px;">
                                                <span style="background: rgba(0, 122, 255, 0.1); color: var(--blue); padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 700;">${o.service}</span>
                                                <span style="color: rgba(255,255,255,0.4); font-size: 12px;">${o.date || 'N/A'}</span>
                                            </div>
                                            <h4 style="font-size: 18px; margin-bottom: 8px;">${o.clientName}</h4>
                                            <div style="display: flex; gap: 8px; align-items: flex-start;">
                                                <i class="fas fa-map-marker-alt" style="color: var(--blue); margin-top: 4px;"></i>
                                                <p style="color: rgba(255,255,255,0.7); font-size: 14px; line-height: 1.4;">${o.message || 'No address provided'}</p>
                                            </div>
                                        </div>
                                        <div style="text-align: right;">
                                            <span class="status-badge ${o.status === 'completed' ? 'status-active' : 'status-pending'}">${o.status === 'completed' ? 'Completed' : 'Pending'}</span>
                                        </div>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </main>
                </div>
            `;
            }

            // Dashboard operations
            async function updateProfilePhoto() {
                const input = document.createElement('input');
                input.type = 'file'; input.accept = 'image/*';
                input.onchange = async (e) => {
                    const file = e.target.files[0];
                    if (!file || file.size > 4 * 1024 * 1024) { showToast('Image too large (max 4MB)', 'error'); return; }
                    const reader = new FileReader();
                    reader.onload = async (event) => {
                        const p = cache.photographers.find(x => x.email === currentUser.email);
                        if (p) {
                            p.profilePhoto = event.target.result;
                            await db.collection('photographers').doc(p.id).update({
                                profilePhoto: p.profilePhoto,
                                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                            });
                            showToast('Profile photo updated!', 'success');
                            loadPhotographerDashboard();
                        }
                    };
                    reader.readAsDataURL(file);
                };
                input.click();
            }

            async function updateLabProfilePhoto() {
                const input = document.createElement('input');
                input.type = 'file'; input.accept = 'image/*';
                input.onchange = async (e) => {
                    const file = e.target.files[0];
                    if (!file || file.size > 4 * 1024 * 1024) { showToast('Image too large (max 4MB)', 'error'); return; }
                    const reader = new FileReader();
                    reader.onload = async (event) => {
                        const lab = cache.printingLabs.find(x => x.email === currentUser.email);
                        if (lab) {
                            lab.profilePhoto = event.target.result;
                            await db.collection('printingLabs').doc(lab.id).update({
                                profilePhoto: lab.profilePhoto,
                                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                            });
                            showToast('Lab logo updated!', 'success');
                            loadPrintingLabDashboard();
                        }
                    };
                    reader.readAsDataURL(file);
                };
                input.click();
            }

            async function handleDashboardUpload(e) {
                const p = cache.photographers.find(x => x.email === currentUser.email);
                const files = Array.from(e.target.files);
                let uploaded = 0;
                for (let file of files) {
                    if (file.size > 4 * 1024 * 1024) continue;
                    if ((p.albums?.length || 0) + uploaded >= 6) break;

                    const reader = new FileReader();
                    reader.onload = async (e) => {
                        await db.collection('photographers').doc(p.id).update({
                            albums: firebase.firestore.FieldValue.arrayUnion(e.target.result),
                            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                        });
                        uploaded++;
                        if (!p.albums) p.albums = [];
                        p.albums.push(e.target.result);
                        if (uploaded === files.length || p.albums.length === 6) {
                            loadPhotographerDashboard();
                            if (p.albums.length === 6) showToast('Profile now active!', 'success');
                        }
                    };
                    reader.readAsDataURL(file);
                }
            }

            async function handleLabDashboardUpload(e) {
                const lab = cache.printingLabs.find(x => x.email === currentUser.email);
                const files = Array.from(e.target.files);
                let uploaded = 0;
                for (let file of files) {
                    if (file.size > 4 * 1024 * 1024) continue;
                    if ((lab.samples?.length || 0) + uploaded >= 6) break;

                    const reader = new FileReader();
                    reader.onload = async (e) => {
                        await db.collection('printingLabs').doc(lab.id).update({
                            samples: firebase.firestore.FieldValue.arrayUnion(e.target.result),
                            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                        });
                        uploaded++;
                        if (!lab.samples) lab.samples = [];
                        lab.samples.push(e.target.result);
                        if (uploaded === files.length || lab.samples.length === 6) {
                            loadPrintingLabDashboard();
                            if (lab.samples.length === 6) showToast('Lab now visible!', 'success');
                        }
                    };
                    reader.readAsDataURL(file);
                }
            }

            async function deleteAlbum(idx) {
                const p = cache.photographers.find(x => x.email === currentUser.email);
                if (p.albums && p.albums[idx]) {
                    const updated = [...p.albums];
                    updated.splice(idx, 1);
                    await db.collection('photographers').doc(p.id).update({
                        albums: updated,
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    });
                    p.albums = updated;
                    loadPhotographerDashboard();
                    showToast('Album removed', 'info');
                }
            }

            async function deleteLabSample(idx) {
                const lab = cache.printingLabs.find(x => x.email === currentUser.email);
                if (lab.samples && lab.samples[idx]) {
                    const updated = [...lab.samples];
                    updated.splice(idx, 1);
                    await db.collection('printingLabs').doc(lab.id).update({
                        samples: updated,
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    });
                    lab.samples = updated;
                    loadPrintingLabDashboard();
                    showToast('Sample removed', 'info');
                }
            }

            // ==================== BOOKING & ORDER FUNCTIONS ====================
            async function openBookingModal(photographerId) {
                const p = cache.photographers.find(x => x.id === photographerId);
                if (!p) return;

                // Pricing logic: Premium = 100/sheet, Standard = 80/sheet
                const isPremium = p.plan === 'premium';
                const pricePerSheet = isPremium ? 100 : 80;

                const modal = document.createElement('div');
                modal.className = 'modal-overlay';
                modal.style.display = 'flex';
                modal.innerHTML = `
                <div class="modal-content">
                    <button class="close-modal" onclick="this.parentElement.parentElement.remove()"><i class="fas fa-times"></i></button>
                    <div class="modal-scroll-area">
                        <div class="modal-header">
                            <h2 class="modal-title">Book Designer</h2>
                            <p class="modal-subtitle">${p.name} • ${p.specialty}</p>
                        </div>
                        <form id="bookingForm">
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                                <div class="form-group"><label class="form-label">Your Name</label><input type="text" class="form-control" id="clientName" required></div>
                                <div class="form-group"><label class="form-label">Phone</label><input type="tel" class="form-control" id="clientPhone" required></div>
                            </div>
                            <div class="form-group"><label class="form-label">Email</label><input type="email" class="form-control" id="clientEmail" required></div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                                <div class="form-group"><label class="form-label">Event Date</label><input type="date" class="form-control" id="eventDate" required></div>
                                <div class="form-group">
                                    <label class="form-label">Number of Sheets</label>
                                    <input type="number" class="form-control" id="numSheets" min="1" max="100" value="1" oninput="document.getElementById('totalPriceDisplay').innerText = 'Total: ₹' + (this.value * ${pricePerSheet})">
                                    <small style="color: ${isPremium ? 'var(--accent-gold)' : 'rgba(255,255,255,0.5)'}; font-weight: ${isPremium ? '600' : '400'};">₹${pricePerSheet} per sheet ${isPremium ? '(Premium)' : ''}</small>
                                </div>
                            </div>
                            <div style="margin-bottom: 20px; text-align: right;">
                                <span id="totalPriceDisplay" style="font-size: 18px; font-weight: 700; color: ${isPremium ? 'var(--accent-gold)' : 'var(--green)'};">Total: ₹${pricePerSheet}</span>
                            </div>
                            <div class="form-group"><label class="form-label">Address</label><textarea class="form-control" id="message" rows="3" placeholder="Enter your full address..."></textarea></div>
                            
                            <!-- Payment Section -->
                            <div style="margin-top: 25px; padding-top: 25px; border-top: 1px solid rgba(255,255,255,0.1);">
                                <h4 style="color: var(--accent-gold); margin-bottom: 15px; font-size: 16px; display: flex; align-items: center; gap: 8px;">
                                    <i class="fas fa-wallet"></i> Advance Payment (50% Required)
                                </h4>
                                <div style="background: rgba(255,255,255,0.02); padding: 15px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.05); display: flex; gap: 20px; align-items: center;">
                                    <div style="width: 100px; height: 100px; background: white; padding: 5px; border-radius: 8px;">
                                        <!-- Placeholder QR Code -->
                                        <img src="https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=upi://pay?pa=999999999@upi&pn=AlbumDesigning" style="width: 100%; height: 100%; object-fit: contain;">
                                    </div>
                                    <div style="flex: 1;">
                                        <div style="font-size: 13px; color: rgba(255,255,255,0.5); margin-bottom: 5px;">UPI ID:</div>
                                        <div style="font-family: monospace; font-size: 16px; font-weight: 600; margin-bottom: 10px; color: white; display: flex; align-items: center; gap: 8px;">
                                            9999999999@upi <i class="far fa-copy" style="cursor: pointer; opacity: 0.7;" onclick="navigator.clipboard.writeText('9999999999@upi'); showToast('UPI ID Copied', 'success')"></i>
                                        </div>
                                        <div style="font-size: 11px; color: var(--accent-gold);">* Please pay 50% of total amount to confirm booking.</div>
                                    </div>
                                </div>
                                <div class="form-group" style="margin-top: 20px;">
                                    <label class="form-label" style="display: flex; justify-content: space-between;">
                                        Upload Payment Proof <span style="color: var(--primary-red); font-size: 11px;">* REQUIRED</span>
                                    </label>
                                    <div class="upload-zone-compact" id="paymentProofZone" onclick="document.getElementById('paymentProofInput').click()" style="border-style: dashed;">
                                        <i class="fas fa-receipt" style="color: rgba(255,255,255,0.5); font-size: 24px;"></i>
                                        <div style="margin-top: 8px; font-size: 13px;">Click to upload screenshot</div>
                                        <input type="file" id="paymentProofInput" class="file-input" accept="image/*" onchange="handlePaymentProof(event)">
                                    </div>
                                    <div id="paymentProofPreview" style="margin-top: 10px; display: none;">
                                        <div style="background: rgba(0,210,106,0.1); padding: 8px 12px; border-radius: 6px; display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--green);">
                                            <i class="fas fa-check-circle"></i> Proof Uploaded
                                            <button type="button" class="btn btn-sm btn-danger" style="margin-left: auto; padding: 2px 8px; height: auto;" onclick="removePaymentProof()">Remove</button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </form>
                    </div>
                    <div class="modal-footer" style="display: flex; gap: 10px;">
                        <button type="button" class="btn btn-secondary" onclick="loadPrintingLabsPage()" style="flex: 1;">
                            <i class="fas fa-print"></i> Printing Labs
                        </button>
                        <button type="button" class="btn btn-primary" onclick="submitBooking('${photographerId}')" style="flex: 2;">
                            <i class="fab fa-whatsapp"></i> Send to WhatsApp
                        </button>
                    </div>
                </div>
            `;
                document.body.appendChild(modal);
            }

            async function openPrintOrderModal(labId) {
                const lab = cache.printingLabs.find(x => x.id === labId);
                if (!lab) return;

                const modal = document.createElement('div');
                modal.className = 'modal-overlay';
                modal.style.display = 'flex';
                modal.innerHTML = `
                <div class="modal-content">
                    <button class="close-modal" onclick="this.parentElement.parentElement.remove()"><i class="fas fa-times"></i></button>
                    <div class="modal-scroll-area">
                        <div class="modal-header">
                            <h2 class="modal-title">Place Print Order</h2>
                            <p class="modal-subtitle">${lab.name} • ${lab.specialty || 'Printing Lab'}</p>
                        </div>
                        <form id="printOrderForm">
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                                <div class="form-group"><label class="form-label">Your Name</label><input type="text" class="form-control" id="clientName" required></div>
                                <div class="form-group"><label class="form-label">Phone</label><input type="tel" class="form-control" id="clientPhone" required></div>
                            </div>
                            <div class="form-group"><label class="form-label">Email</label><input type="email" class="form-control" id="clientEmail" required></div>
                            <div class="form-group"><label class="form-label">Booking Date</label><input type="date" class="form-control" id="deadline"></div>
                            <div class="form-group"><label class="form-label">Address</label><textarea class="form-control" id="message" rows="3" placeholder="Enter your full address..."></textarea></div>
                            
                            <!-- Payment Section -->
                            <div style="margin-top: 25px; padding-top: 25px; border-top: 1px solid rgba(255,255,255,0.1);">
                                <h4 style="color: var(--blue); margin-bottom: 15px; font-size: 16px; display: flex; align-items: center; gap: 8px;">
                                    <i class="fas fa-wallet"></i> Advance Payment (50% Required)
                                </h4>
                                <div style="background: rgba(255,255,255,0.02); padding: 15px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.05); display: flex; gap: 20px; align-items: center;">
                                    <div style="width: 100px; height: 100px; background: white; padding: 5px; border-radius: 8px;">
                                        <img src="https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=upi://pay?pa=9999999999@upi&pn=AlbumDesigning" style="width: 100%; height: 100%; object-fit: contain;">
                                    </div>
                                    <div style="flex: 1;">
                                        <div style="font-size: 13px; color: rgba(255,255,255,0.5); margin-bottom: 5px;">UPI ID:</div>
                                        <div style="font-family: monospace; font-size: 16px; font-weight: 600; margin-bottom: 10px; color: white; display: flex; align-items: center; gap: 8px;">
                                            9392221762@upi <i class="far fa-copy" style="cursor: pointer; opacity: 0.7;" onclick="navigator.clipboard.writeText('999999999@upi'); showToast('UPI ID Copied', 'success')"></i>
                                        </div>
                                        <div style="font-size: 11px; color: var(--blue);">* Please pay 50% of total amount to confirm order.</div>
                                    </div>
                                </div>
                                <div class="form-group" style="margin-top: 20px;">
                                    <label class="form-label" style="display: flex; justify-content: space-between;">
                                        Upload Payment Proof <span style="color: var(--primary-red); font-size: 11px;">* REQUIRED</span>
                                    </label>
                                    <div class="upload-zone-compact" id="paymentProofZone" onclick="document.getElementById('paymentProofInput').click()" style="border-style: dashed;">
                                        <i class="fas fa-receipt" style="color: rgba(255,255,255,0.5); font-size: 24px;"></i>
                                        <div style="margin-top: 8px; font-size: 13px;">Click to upload screenshot</div>
                                        <input type="file" id="paymentProofInput" class="file-input" accept="image/*" onchange="handlePaymentProof(event)">
                                    </div>
                                    <div id="paymentProofPreview" style="margin-top: 10px; display: none;">
                                        <div style="background: rgba(0,210,106,0.1); padding: 8px 12px; border-radius: 6px; display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--green);">
                                            <i class="fas fa-check-circle"></i> Proof Uploaded
                                            <button type="button" class="btn btn-sm btn-danger" style="margin-left: auto; padding: 2px 8px; height: auto;" onclick="removePaymentProof()">Remove</button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </form>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-info" onclick="submitPrintOrder('${labId}')" style="width: 100%;">
                            <i class="fab fa-whatsapp"></i> Send Order via WhatsApp
                        </button>
                    </div>
                </div>
            `;
                document.body.appendChild(modal);
            }

            function selectService(el, service) {
                document.querySelectorAll('.service-option').forEach(x => x.classList.remove('selected'));
                el.classList.add('selected');
                document.getElementById('serviceType').value = service;
            }

            async function submitBooking(photographerId) {
                const p = cache.photographers.find(x => x.id === photographerId);
                // Service Type removed from UI, defaulting to "General Booking"
                const service = "General Booking";

                const name = document.getElementById('clientName').value;
                const phone = document.getElementById('clientPhone').value;
                const email = document.getElementById('clientEmail').value;
                const date = document.getElementById('eventDate').value;
                const msg = document.getElementById('message').value;
                const sheets = document.getElementById('numSheets').value || 1;

                // Pricing logic: Premium = 100/sheet, Standard = 80/sheet
                const pricePerSheet = p.plan === 'premium' ? 100 : 80;
                const estimatedPrice = sheets * pricePerSheet;

                if (!name || !phone || !email || !date) {
                    showToast('Fill all fields', 'error');
                    return;
                }

                if (!tempPaymentProof) {
                    showToast('Please upload payment proof (50% Payment)', 'error');
                    document.getElementById('paymentProofZone').style.borderColor = 'var(--primary-red)';
                    return;
                }

                // Generate unique booking ID first
                let bookingId = 'BK' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substring(2, 6).toUpperCase();

                // Save to Firebase first (to ensure booking is saved)
                try {
                    const booking = {
                        bookingId,
                        photographerId, photographerName: p.name, photographerEmail: p.email,
                        clientName: name, clientPhone: phone, clientEmail: email,
                        service, date, message: msg, status: 'pending', price: estimatedPrice,
                        paymentStats: '50% Paid', paymentProof: tempPaymentProof,
                        createdAt: firebase.firestore.FieldValue.serverTimestamp()
                    };
                    await db.collection('bookings').add(booking);
                    cache.bookings = null; // Force cache refresh
                    await getCachedData('bookings', true);
                    tempPaymentProof = null;
                } catch (error) {
                    console.log('Could not save booking to database:', error.message);
                }

                // Send WhatsApp message - Professional format with emojis
                const adminPhone = '919392221762';
                const whatsappText = `📸  *ALBUM DESIGNING*
_Photography & Printing Platform_
━━━━━━━━━━━━━━━━━━━━

🔔  *NEW BOOKING REQUEST*

📋  *Booking ID:* ${bookingId}

👨‍🎨  *DESIGNER DETAILS*
• Name: ${p.name}
• Specialty: ${p.specialty || 'Designer'}
• Email: ${p.email || 'N/A'}

📦  *ORDER DETAILS*
• Sheets: ${sheets}
• Total Price: ₹${estimatedPrice.toLocaleString()}
• Advance Paid: 50% (₹${Math.round(estimatedPrice / 2).toLocaleString()})
• Event Date: ${date}

👤  *CLIENT DETAILS*
• Name: ${name}
• Phone: ${phone}
• Email: ${email}${msg ? `
• Address: ${msg}` : ''}

━━━━━━━━━━━━━━━━━━━━
✅  Payment Proof: Attached in Dashboard
⏳  Status: Awaiting Confirmation
━━━━━━━━━━━━━━━━━━━━

🙏  _Thank you for choosing Album Designing!_
🌐  albumdesigning.in`;

                window.open(`https://wa.me/${adminPhone}?text=${encodeURIComponent(whatsappText)}`, '_blank');

                // Close modal and show success
                document.querySelector('.modal-overlay').remove();
                showToast('Booking saved! WhatsApp message sent.', 'success');
                showToast(`Booking ID: ${bookingId}`, 'info');
            }

            async function submitPrintOrder(labId) {
                const lab = cache.printingLabs.find(x => x.id === labId);
                // Service Type removed from UI
                const service = "General Print Order";

                const name = document.getElementById('clientName').value;
                const phone = document.getElementById('clientPhone').value;
                const email = document.getElementById('clientEmail').value;
                // Quantity field not present in UI
                const deadline = document.getElementById('deadline').value;
                const msg = document.getElementById('message').value;

                if (!name || !phone || !email) {
                    showToast('Fill all required fields', 'error');
                    return;
                }

                if (!tempPaymentProof) {
                    showToast('Please upload payment proof (50% Payment)', 'error');
                    document.getElementById('paymentProofZone').style.borderColor = 'var(--primary-red)';
                    return;
                }

                // Generate unique order ID first
                const orderId = 'PO' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substring(2, 6).toUpperCase();

                // Save to Firebase first (to ensure order is saved)
                try {
                    const order = {
                        orderId,
                        labId, labName: lab.name, labEmail: lab.email,
                        clientName: name, clientPhone: phone, clientEmail: email,
                        service, deadline, message: msg, status: 'pending',
                        paymentStats: '50% Paid', paymentProof: tempPaymentProof,
                        createdAt: firebase.firestore.FieldValue.serverTimestamp()
                    };
                    await db.collection('printOrders').add(order);
                    cache.printOrders = null; // Force cache refresh
                    await getCachedData('printOrders', true);
                    tempPaymentProof = null;
                } catch (error) {
                    console.log('Could not save order to database:', error.message);
                }

                // Send WhatsApp message - Professional format with emojis
                const adminPhone = '919392221762';
                const whatsappText = `🖨️  *ALBUM DESIGNING*
_Photography & Printing Platform_
━━━━━━━━━━━━━━━━━━━━

🔔  *NEW PRINT ORDER*

📋  *Order ID:* ${orderId}

🏭  *PRINTING LAB DETAILS*
• Lab Name: ${lab.name}
• Email: ${lab.email || 'N/A'}
• Location: ${lab.location || 'N/A'}

👤  *CLIENT DETAILS*
• Name: ${name}
• Phone: ${phone}
• Email: ${email}${deadline ? `
• Booking Date: ${deadline}` : ''}${msg ? `
• Address: ${msg}` : ''}

💳  *PAYMENT INFO*
• Advance Paid: 50%

━━━━━━━━━━━━━━━━━━━━
✅  Payment Proof: Attached in Dashboard
⏳  Status: Awaiting Confirmation
━━━━━━━━━━━━━━━━━━━━

🙏  _Thank you for choosing Album Designing!_
🌐  albumdesigning.in`;

                window.open(`https://wa.me/${adminPhone}?text=${encodeURIComponent(whatsappText)}`, '_blank');

                // Close modal and show success
                document.querySelector('.modal-overlay').remove();
                showToast('Order saved! WhatsApp message sent.', 'success');
                showToast(`Order ID: ${orderId}`, 'info');
            }

            // Handle Payment Proof File
            let tempPaymentProof = null;
            function handlePaymentProof(event) {
                const file = event.target.files[0];
                if (!file) return;

                if (file.size > 2 * 1024 * 1024) { // 2MB limit
                    showToast('File is too large. Max 2MB.', 'error');
                    return;
                }

                const reader = new FileReader();
                reader.onload = (e) => {
                    tempPaymentProof = e.target.result;
                    document.getElementById('paymentProofZone').style.display = 'none';
                    document.getElementById('paymentProofPreview').style.display = 'block';
                    showToast('Payment proof attached!', 'success');
                };
                reader.readAsDataURL(file);
            }

            function removePaymentProof() {
                tempPaymentProof = null;
                document.getElementById('paymentProofInput').value = '';
                document.getElementById('paymentProofZone').style.display = 'block';
                document.getElementById('paymentProofPreview').style.display = 'none';
            }

            // ==================== ADMIN DASHBOARD ====================
            async function loadAdminDashboard() {
                if (!currentUserData || currentUserData.role !== 'admin') {
                    showToast('Access denied. Admin only.', 'error');
                    loadWebsite();
                    return;
                }

                const [photographers, printingLabs, bookings, printOrders] = await Promise.all([
                    getCachedData('photographers'),
                    getCachedData('printingLabs'),
                    getCachedData('bookings'),
                    getCachedData('printOrders')
                ]);

                const totalEarnings = bookings.reduce((sum, b) => sum + (b.price || 0), 0) + printOrders.reduce((sum, o) => sum + (o.price || 0), 0);
                const activePhotographers = photographers.filter(p => p.approved === true).length;
                const activeLabs = printingLabs.filter(l => l.approved === true).length;
                // Show ALL unapproved profiles, not just those with 6+ photos
                const pendingPhotographers = photographers.filter(p => p.approved !== true).length;
                const pendingLabs = printingLabs.filter(l => l.approved !== true).length;
                const totalPending = pendingPhotographers + pendingLabs;

                document.getElementById('app').innerHTML = `
                <div class="dashboard-container" id="admin-overview">
                    <aside class="sidebar">
                        <div class="sidebar-logo" style="color: var(--accent-gold);"><i class="fas fa-crown"></i> Admin Panel</div>
                        <ul class="nav-menu">
                            <li class="nav-item"><a class="nav-link active" onclick="loadAdminDashboard()"><i class="fas fa-tachometer-alt"></i> Overview</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminApprovals()"><i class="fas fa-user-check"></i> Approvals ${totalPending > 0 ? `<span style="background: var(--primary-red); padding: 2px 8px; border-radius: 10px; font-size: 11px;">${totalPending}</span>` : ''}</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPhotographers()"><i class="fas fa-palette"></i> Designers</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPrintingLabs()"><i class="fas fa-print"></i> Printing Labs</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminBookings()"><i class="fas fa-calendar-check"></i> Bookings</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPrintOrders()"><i class="fas fa-shopping-cart"></i> Orders</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadWebsite()"><i class="fas fa-home"></i> Back to Home</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="logout()"><i class="fas fa-sign-out-alt"></i> Logout</a></li>
                        </ul>
                    </aside>
                    <main class="main-content">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 30px;">
                            <h1 class="page-title" style="margin: 0;">Admin Dashboard</h1>
                            <div style="display: flex; gap: 10px;">
                                <span style="background: rgba(0,210,106,0.1); color: var(--green); padding: 4px 12px; border-radius: 20px; font-size: 12px; font-weight: 600; display: flex; align-items: center; gap: 6px;">
                                    <span style="width: 8px; height: 8px; background: var(--green); border-radius: 50%; display: inline-block; animation: glow-pulse 2s infinite;"></span> Realtime Active
                                </span>
                            </div>
                        </div>
                        <div class="admin-stats-grid">
                            <div class="admin-stat-card" style="background: linear-gradient(135deg, #ff6b35, #f7931e); cursor: pointer;" onclick="loadAdminApprovals()">
                                <div class="admin-stat-icon"><i class="fas fa-user-check"></i></div>
                                <div class="admin-stat-value">${totalPending}</div>
                                <div class="admin-stat-label">Pending Approvals</div>
                            </div>
                            <div class="admin-stat-card" style="background: linear-gradient(135deg, var(--primary-red), #c0392b); cursor: pointer;" onclick="loadAdminPhotographers()">
                                <div class="admin-stat-icon"><i class="fas fa-palette"></i></div>
                                <div class="admin-stat-value">${photographers.length}</div>
                                <div class="admin-stat-label">Total Designers</div>
                                <div style="display: flex; gap: 8px; margin-top: 10px; font-size: 11px;">
                                    <span style="background: rgba(255,215,0,0.3); color: var(--accent-gold); padding: 2px 8px; border-radius: 10px;"><i class="fas fa-crown" style="margin-right: 3px;"></i>${photographers.filter(p => p.plan === 'premium').length} Premium</span>
                                    <span style="background: rgba(255,255,255,0.2); padding: 2px 8px; border-radius: 10px;">${photographers.filter(p => p.plan !== 'premium').length} Standard</span>
                                </div>
                            </div>
                            <div class="admin-stat-card blue">
                                <div class="admin-stat-icon"><i class="fas fa-print"></i></div>
                                <div class="admin-stat-value">${printingLabs.length}</div>
                                <div class="admin-stat-label">Printing Labs (${activeLabs} active)</div>
                            </div>
                            <div class="admin-stat-card green" onclick="loadAdminBookings()" style="cursor: pointer;">
                                <div class="admin-stat-icon"><i class="fas fa-calendar-check"></i></div>
                                <div class="admin-stat-value">${bookings.length + printOrders.length}</div>
                                <div class="admin-stat-label">Total Orders</div>
                                <div style="display: flex; gap: 8px; margin-top: 10px; font-size: 11px;">
                                    <span style="background: rgba(255,46,77,0.3); padding: 2px 8px; border-radius: 10px;">${bookings.length} Bookings</span>
                                    <span style="background: rgba(52,152,219,0.3); padding: 2px 8px; border-radius: 10px;">${printOrders.length} Prints</span>
                                </div>
                            </div>
                            <div class="admin-stat-card gold">
                                <div class="admin-stat-icon"><i class="fas fa-rupee-sign"></i></div>
                                <div class="admin-stat-value">₹${totalEarnings.toLocaleString()}</div>
                                <div class="admin-stat-label">Total Revenue</div>
                            </div>
                        </div>

                        <!-- Realtime Activity Feed (Quick View) -->
                        <div style="margin-top: 40px;">
                            <!-- Pending Requests Alert -->
                            ${bookings.filter(b => b.status === 'pending').length + printOrders.filter(o => o.status === 'pending').length > 0 ? `
                            <div style="background: linear-gradient(135deg, rgba(255,193,7,0.1), rgba(255,165,0,0.05)); border: 1px solid rgba(255,193,7,0.3); border-radius: 16px; padding: 20px; margin-bottom: 25px; display: flex; align-items: center; justify-content: space-between;">
                                <div style="display: flex; align-items: center; gap: 15px;">
                                    <div style="width: 50px; height: 50px; background: rgba(255,193,7,0.2); border-radius: 50%; display: flex; align-items: center; justify-content: center;">
                                        <i class="fas fa-bell" style="color: #ffc107; font-size: 22px; animation: glow-pulse 2s infinite;"></i>
                                    </div>
                                    <div>
                                        <h4 style="margin: 0 0 4px 0; color: #ffc107;">Pending Requests</h4>
                                        <p style="margin: 0; color: rgba(255,255,255,0.6); font-size: 13px;">
                                            ${bookings.filter(b => b.status === 'pending').length} booking requests • ${printOrders.filter(o => o.status === 'pending').length} print orders awaiting action
                                        </p>
                                    </div>
                                </div>
                                <button class="btn btn-primary btn-sm" onclick="loadAdminBookings()" style="background: #ffc107; color: black; border-color: #ffc107;"><i class="fas fa-arrow-right"></i> View All</button>
                            </div>
                            ` : ''}
                            
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px;">
                            <div style="background: rgba(255,255,255,0.02); padding: 25px; border-radius: 20px; border: 1px solid rgba(255,255,255,0.05);">
                                <h3 style="font-size: 18px; margin-bottom: 20px; display: flex; align-items: center; justify-content: space-between;">
                                    <span style="display: flex; align-items: center; gap: 10px;"><i class="fas fa-calendar-check" style="color: var(--primary-red);"></i> Recent Bookings</span>
                                    ${bookings.filter(b => b.status === 'pending').length > 0 ? `<span style="background: var(--primary-red); color: white; padding: 2px 8px; border-radius: 10px; font-size: 11px;">${bookings.filter(b => b.status === 'pending').length} NEW</span>` : ''}
                                </h3>
                                <div style="display: grid; gap: 12px;">
                                    ${bookings.slice().reverse().slice(0, 5).map(b => `
                                        <div style="padding: 12px 15px; background: ${b.status === 'pending' ? 'rgba(255,193,7,0.05)' : 'rgba(255,255,255,0.03)'}; border-radius: 10px; font-size: 13px; display: flex; justify-content: space-between; align-items: center; border-left: 3px solid ${b.status === 'pending' ? '#ffc107' : 'var(--green)'}; transition: all 0.3s;" onmouseover="this.style.transform='translateX(5px)'" onmouseout="this.style.transform='translateX(0)'">
                                            <div>
                                                <div style="font-weight: 600;">${b.clientName}</div>
                                                <div style="color: rgba(255,255,255,0.5); font-size: 11px; margin-top: 2px;">→ ${b.photographerName} • ${b.service}</div>
                                                <div style="color: rgba(255,255,255,0.4); font-size: 10px; margin-top: 2px;"><i class="fas fa-map-marker-alt" style="margin-right: 4px;"></i>${b.message ? b.message.substring(0, 30) + '...' : 'No address'}</div>
                                            </div>
                                            <div style="text-align: right;">
                                                <div style="color: var(--green); font-weight: 600;">₹${b.price || 0}</div>
                                                <span style="font-size: 9px; padding: 2px 6px; border-radius: 4px; background: ${b.status === 'pending' ? 'rgba(255,193,7,0.2)' : 'rgba(0,210,106,0.2)'}; color: ${b.status === 'pending' ? '#ffc107' : 'var(--green)'}; text-transform: uppercase; font-weight: 700;">${b.status}</span>
                                            </div>
                                        </div>
                                    `).join('') || '<p style="color: rgba(255,255,255,0.3); font-size: 13px;">No recent bookings</p>'}
                                </div>
                            </div>
                            <div style="background: rgba(255,255,255,0.02); padding: 25px; border-radius: 20px; border: 1px solid rgba(255,255,255,0.05);">
                                <h3 style="font-size: 18px; margin-bottom: 20px; display: flex; align-items: center; justify-content: space-between;">
                                    <span style="display: flex; align-items: center; gap: 10px;"><i class="fas fa-print" style="color: var(--blue);"></i> Recent Print Orders</span>
                                    ${printOrders.filter(o => o.status === 'pending').length > 0 ? `<span style="background: var(--blue); color: white; padding: 2px 8px; border-radius: 10px; font-size: 11px;">${printOrders.filter(o => o.status === 'pending').length} NEW</span>` : ''}
                                </h3>
                                <div style="display: grid; gap: 12px;">
                                    ${printOrders.slice().reverse().slice(0, 5).map(o => `
                                        <div style="padding: 12px 15px; background: ${o.status === 'pending' ? 'rgba(255,193,7,0.05)' : 'rgba(255,255,255,0.03)'}; border-radius: 10px; font-size: 13px; display: flex; justify-content: space-between; align-items: center; border-left: 3px solid ${o.status === 'pending' ? '#ffc107' : 'var(--blue)'}; transition: all 0.3s;" onmouseover="this.style.transform='translateX(5px)'" onmouseout="this.style.transform='translateX(0)'">
                                            <div>
                                                <div style="font-weight: 600;">${o.clientName}</div>
                                                <div style="color: rgba(255,255,255,0.5); font-size: 11px; margin-top: 2px;">→ ${o.labName} • ${o.service}</div>
                                                <div style="color: rgba(255,255,255,0.4); font-size: 10px; margin-top: 2px;"><i class="fas fa-map-marker-alt" style="margin-right: 4px;"></i>${o.message ? o.message.substring(0, 30) + '...' : 'No address'}</div>
                                            </div>
                                            <div style="text-align: right;">
                                                <span style="font-size: 9px; padding: 2px 6px; border-radius: 4px; background: ${o.status === 'pending' ? 'rgba(255,193,7,0.2)' : 'rgba(52,152,219,0.2)'}; color: ${o.status === 'pending' ? '#ffc107' : 'var(--blue)'}; text-transform: uppercase; font-weight: 700;">${o.status}</span>
                                            </div>
                                        </div>
                                    `).join('') || '<p style="color: rgba(255,255,255,0.3); font-size: 13px;">No recent orders</p>'}
                                </div>
                            </div>
                            </div>
                        </div>
                    </main>
                </div>
            `;
            }

            async function loadAdminApprovals() {
                const [photographers, printingLabs] = await Promise.all([
                    getCachedData('photographers'),
                    getCachedData('printingLabs')
                ]);

                // Show ALL unapproved profiles (not just those with 6+ photos)
                const pendingPhotographers = photographers.filter(p => p.approved !== true);
                const pendingLabs = printingLabs.filter(l => l.approved !== true);

                document.getElementById('app').innerHTML = `
                <div class="dashboard-container">
                    <aside class="sidebar">
                        <div class="sidebar-logo" style="color: var(--accent-gold);"><i class="fas fa-crown"></i> Admin Panel</div>
                        <ul class="nav-menu">
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminDashboard()"><i class="fas fa-tachometer-alt"></i> Overview</a></li>
                            <li class="nav-item"><a class="nav-link active"><i class="fas fa-user-check"></i> Approvals</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPhotographers()"><i class="fas fa-palette"></i> Designers</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPrintingLabs()"><i class="fas fa-print"></i> Printing Labs</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminBookings()"><i class="fas fa-calendar-check"></i> Bookings</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPrintOrders()"><i class="fas fa-shopping-cart"></i> Orders</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadWebsite()"><i class="fas fa-home"></i> Back to Home</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="logout()"><i class="fas fa-sign-out-alt"></i> Logout</a></li>
                        </ul>
                    </aside>
                    <main class="main-content">
                        <h1 class="page-title">Profile Approvals</h1>
                        <p style="color: rgba(255,255,255,0.6); margin-bottom: 30px;">Review and approve new profiles. Approved profiles will be visible on the public website.</p>

                        ${(pendingPhotographers.length === 0 && pendingLabs.length === 0) ? `
                            <div style="text-align: center; padding: 60px 20px; background: rgba(255,255,255,0.03); border-radius: 16px; border: 1px solid rgba(255,255,255,0.05);">
                                <i class="fas fa-check-circle" style="font-size: 64px; color: var(--green); margin-bottom: 20px;"></i>
                                <h3 style="margin: 0 0 10px 0;">All Caught Up!</h3>
                                <p style="color: rgba(255,255,255,0.5); margin: 0;">No profiles pending approval at this time.</p>
                            </div>
                        ` : ''}

                        ${pendingPhotographers.length > 0 ? `
                            <div style="margin-bottom: 40px;">
                                <h2 style="font-size: 20px; margin-bottom: 20px; display: flex; align-items: center; gap: 10px;">
                                    <i class="fas fa-palette" style="color: var(--primary-red);"></i> 
                                    Pending Designers (${pendingPhotographers.length})
                                    <span style="font-size: 12px; background: rgba(255,215,0,0.15); color: var(--accent-gold); padding: 3px 10px; border-radius: 20px; font-weight: 600;">${pendingPhotographers.filter(p => p.plan === 'premium').length} Premium</span>
                                    <span style="font-size: 12px; background: rgba(255,255,255,0.1); color: rgba(255,255,255,0.6); padding: 3px 10px; border-radius: 20px; font-weight: 600;">${pendingPhotographers.filter(p => p.plan !== 'premium').length} Standard</span>
                                </h2>
                                <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(350px, 1fr)); gap: 20px;">
                                    ${pendingPhotographers.map(p => `
                                        <div class="approval-card" style="background: rgba(255,255,255,0.03); border-radius: 16px; overflow: hidden; border: 1px solid ${p.plan === 'premium' ? 'rgba(255,215,0,0.3)' : 'rgba(255,255,255,0.08)'}; ${p.plan === 'premium' ? 'box-shadow: 0 0 20px rgba(255,215,0,0.1);' : ''}">
                                            <div style="height: 150px; overflow: hidden; position: relative;">
                                                <img src="${p.albums?.[0] || 'https://placehold.co/400x200/111/333'}" style="width: 100%; height: 100%; object-fit: cover;">
                                                <div style="position: absolute; top: 10px; left: 10px; background: ${p.plan === 'premium' ? 'linear-gradient(135deg, var(--accent-gold), #ff8c00)' : 'rgba(255,255,255,0.2)'}; color: ${p.plan === 'premium' ? 'black' : 'white'}; padding: 4px 10px; border-radius: 20px; font-size: 11px; font-weight: 700; display: flex; align-items: center; gap: 4px;">
                                                    ${p.plan === 'premium' ? '<i class="fas fa-crown"></i> PREMIUM' : '<i class="fas fa-user"></i> STANDARD'}
                                                </div>
                                                <div style="position: absolute; top: 10px; right: 10px; background: var(--primary-red); padding: 4px 10px; border-radius: 20px; font-size: 11px; font-weight: 600;">
                                                    ${p.albums?.length || 0} Albums
                                                </div>
                                            </div>
                                            <div style="padding: 20px;">
                                                <div style="display: flex; align-items: center; gap: 15px; margin-bottom: 15px;">
                                                    <div style="width: 50px; height: 50px; border-radius: 50%; overflow: hidden; background: linear-gradient(135deg, ${p.plan === 'premium' ? 'var(--accent-gold), #ff8c00' : 'var(--primary-red), var(--accent-gold)'}); flex-shrink: 0;">
                                                        ${p.profilePhoto ? `<img src="${p.profilePhoto}" style="width: 100%; height: 100%; object-fit: cover;">` : `<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 18px;">${p.name.charAt(0)}</div>`}
                                                    </div>
                                                    <div>
                                                        <div style="font-weight: 600; font-size: 16px; display: flex; align-items: center; gap: 8px;">${p.name}</div>
                                                        <div style="color: rgba(255,255,255,0.5); font-size: 13px;">${p.specialty}</div>
                                                    </div>
                                                </div>
                                                <div style="font-size: 13px; color: rgba(255,255,255,0.6); margin-bottom: 15px;">
                                                    <div><i class="fas fa-envelope" style="width: 16px; margin-right: 8px;"></i>${p.email}</div>
                                                    <div><i class="fas fa-phone" style="width: 16px; margin-right: 8px;"></i>${p.phone || 'N/A'}</div>
                                                </div>
                                                <div style="display: flex; gap: 10px;">
                                                    <button class="btn ${p.plan === 'premium' ? 'btn-warning' : 'btn-primary'}" style="flex: 1; font-size: 13px; ${p.plan === 'premium' ? 'background: linear-gradient(135deg, var(--accent-gold), #ff8c00); border-color: var(--accent-gold); color: black;' : ''}" onclick="approvePhotographer('${p.id}')">
                                                        <i class="fas fa-check"></i> Approve
                                                    </button>
                                                    <button class="btn btn-danger" style="flex: 1; font-size: 13px;" onclick="rejectPhotographer('${p.id}')">
                                                        <i class="fas fa-times"></i> Reject
                                                    </button>
                                                    <button class="btn btn-secondary" style="font-size: 13px;" onclick="viewProfile('${p.id}')">
                                                        <i class="fas fa-eye"></i>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    `).join('')}
                                </div>
                            </div>
                        ` : ''}

                        ${pendingLabs.length > 0 ? `
                            <div>
                                <h2 style="font-size: 20px; margin-bottom: 20px; display: flex; align-items: center; gap: 10px;">
                                    <i class="fas fa-print" style="color: var(--blue);"></i> 
                                    Pending Printing Labs (${pendingLabs.length})
                                </h2>
                                <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(350px, 1fr)); gap: 20px;">
                                    ${pendingLabs.map(lab => `
                                        <div class="approval-card" style="background: rgba(255,255,255,0.03); border-radius: 16px; overflow: hidden; border: 1px solid rgba(255,255,255,0.08);">
                                            <div style="height: 150px; overflow: hidden; position: relative;">
                                                <img src="${lab.samples?.[0] || 'https://placehold.co/400x200/111/333'}" style="width: 100%; height: 100%; object-fit: cover;">
                                                <div style="position: absolute; top: 10px; right: 10px; background: var(--blue); padding: 4px 10px; border-radius: 20px; font-size: 11px; font-weight: 600;">
                                                    ${lab.samples?.length || 0} Samples
                                                </div>
                                            </div>
                                            <div style="padding: 20px;">
                                                <div style="display: flex; align-items: center; gap: 15px; margin-bottom: 15px;">
                                                    <div style="width: 50px; height: 50px; border-radius: 50%; overflow: hidden; background: linear-gradient(135deg, var(--blue), #2980b9); flex-shrink: 0;">
                                                        ${lab.profilePhoto ? `<img src="${lab.profilePhoto}" style="width: 100%; height: 100%; object-fit: cover;">` : `<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 18px;">${lab.name.charAt(0)}</div>`}
                                                    </div>
                                                    <div>
                                                        <div style="font-weight: 600; font-size: 16px;">${lab.name}</div>
                                                        <div style="color: rgba(255,255,255,0.5); font-size: 13px;">${lab.specialty || 'Album Printing'}</div>
                                                    </div>
                                                </div>
                                                <div style="font-size: 13px; color: rgba(255,255,255,0.6); margin-bottom: 15px;">
                                                    <div><i class="fas fa-envelope" style="width: 16px; margin-right: 8px;"></i>${lab.email}</div>
                                                    <div><i class="fas fa-phone" style="width: 16px; margin-right: 8px;"></i>${lab.phone || 'N/A'}</div>
                                                </div>
                                                <div style="display: flex; gap: 10px;">
                                                    <button class="btn btn-info" style="flex: 1; font-size: 13px;" onclick="approvePrintingLab('${lab.id}')">
                                                        <i class="fas fa-check"></i> Approve
                                                    </button>
                                                    <button class="btn btn-danger" style="flex: 1; font-size: 13px;" onclick="rejectPrintingLab('${lab.id}')">
                                                        <i class="fas fa-times"></i> Reject
                                                    </button>
                                                    <button class="btn btn-secondary" style="font-size: 13px;" onclick="viewPrintingLabProfile('${lab.id}')">
                                                        <i class="fas fa-eye"></i>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    `).join('')}
                                </div>
                            </div>
                        ` : ''}
                    </main>
                </div>
            `;
            }

            async function approvePhotographer(id) {
                if (!id) {
                    showToast('This profile has no ID (cached data). Removing from view...', 'info');
                    cache.photographers = cache.photographers.filter(p => p.id);
                    loadAdminApprovals();
                    return;
                }
                try {
                    await db.collection('photographers').doc(id).update({ approved: true });
                    const p = cache.photographers.find(x => x.id === id);
                    if (p) p.approved = true;
                    showToast('Photographer approved successfully!', 'success');
                    loadAdminApprovals();
                } catch (error) {
                    showToast('Error approving photographer: ' + error.message, 'error');
                }
            }

            async function rejectPhotographer(id) {
                if (!id) {
                    showToast('This profile has no ID (cached data). Removing from view...', 'info');
                    cache.photographers = cache.photographers.filter(p => p.id);
                    loadAdminApprovals();
                    return;
                }
                if (!confirm('Are you sure you want to reject this photographer? This will PERMANENTLY delete their profile from Firebase.')) return;
                try {
                    await db.collection('photographers').doc(id).delete();
                    cache.photographers = cache.photographers.filter(p => p.id !== id);
                    showToast('Photographer rejected and removed.', 'success');
                    loadAdminApprovals();
                } catch (error) {
                    showToast('Error rejecting photographer: ' + error.message, 'error');
                }
            }

            async function approvePrintingLab(id) {
                if (!id) {
                    showToast('This profile has no ID (cached data). Removing from view...', 'info');
                    cache.printingLabs = cache.printingLabs.filter(l => l.id);
                    loadAdminApprovals();
                    return;
                }
                try {
                    await db.collection('printingLabs').doc(id).update({ approved: true });
                    const lab = cache.printingLabs.find(x => x.id === id);
                    if (lab) lab.approved = true;
                    showToast('Printing lab approved successfully!', 'success');
                    loadAdminApprovals();
                } catch (error) {
                    showToast('Error approving printing lab: ' + error.message, 'error');
                }
            }

            async function rejectPrintingLab(id) {
                if (!id) {
                    showToast('This profile has no ID (cached data). Removing from view...', 'info');
                    // Just remove from local cache, don't try to delete from Firebase
                    cache.printingLabs = cache.printingLabs.filter(l => l.id);
                    loadAdminApprovals();
                    return;
                }
                if (!confirm('Are you sure you want to reject this printing lab? This will permanently delete their profile.')) return;
                try {
                    await db.collection('printingLabs').doc(id).delete();
                    cache.printingLabs = cache.printingLabs.filter(l => l.id !== id);
                    showToast('Printing lab rejected and permanently removed.', 'success');
                    loadAdminApprovals();
                } catch (error) {
                    showToast('Error rejecting printing lab: ' + error.message, 'error');
                }
            }

            // Cleanup function to remove ONLY invalid cached profiles (no ID)
            // This does NOT delete from Firebase, only clears bad cache data
            async function cleanupInvalidProfiles() {
                showToast('Cleaning up invalid cached profiles...', 'info');

                // Only remove profiles from cache that have no valid ID
                const validPhotographers = cache.photographers.filter(p => p.id && p.id.length > 0);
                const validLabs = cache.printingLabs.filter(l => l.id && l.id.length > 0);

                const removedPhotographers = cache.photographers.length - validPhotographers.length;
                const removedLabs = cache.printingLabs.length - validLabs.length;

                cache.photographers = validPhotographers;
                cache.printingLabs = validLabs;

                // Force refresh from Firebase to get clean data
                cache.lastFetch.photographers = 0;
                cache.lastFetch.printingLabs = 0;

                showToast(`Removed ${removedPhotographers + removedLabs} invalid cached entries. Refreshing...`, 'success');

                // Reload with fresh data from Firebase
                await getCachedData('photographers', true);
                await getCachedData('printingLabs', true);

                loadAdminApprovals();
            }

            let currentAdminDesignerLetter = 'All';

            async function loadAdminPhotographers(letter = currentAdminDesignerLetter) {
                currentAdminDesignerLetter = letter;
                let photographers = await getCachedData('photographers');

                // Filter by letter
                if (letter !== 'All') {
                    photographers = photographers.filter(p => p.name.toUpperCase().startsWith(letter));
                }

                // Sort Alphabetically
                photographers.sort((a, b) => a.name.localeCompare(b.name));

                const premiumCount = photographers.filter(p => p.plan === 'premium').length;
                const standardCount = photographers.filter(p => p.plan !== 'premium').length;

                document.getElementById('app').innerHTML = `
                <div class="dashboard-container">
                    <aside class="sidebar">
                        <div class="sidebar-logo" style="color: var(--accent-gold);"><i class="fas fa-crown"></i> Admin Panel</div>
                        <ul class="nav-menu">
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminDashboard()"><i class="fas fa-tachometer-alt"></i> Overview</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminApprovals()"><i class="fas fa-user-check"></i> Approvals</a></li>
                            <li class="nav-item"><a class="nav-link active"><i class="fas fa-palette"></i> Designers</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPrintingLabs()"><i class="fas fa-print"></i> Printing Labs</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminBookings()"><i class="fas fa-calendar-check"></i> Bookings</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPrintOrders()"><i class="fas fa-shopping-cart"></i> Orders</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadWebsite()"><i class="fas fa-home"></i> Back to Home</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="logout()"><i class="fas fa-sign-out-alt"></i> Logout</a></li>
                        </ul>
                    </aside>
                    <main class="main-content">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
                            <h1 class="page-title" style="margin: 0;">Manage Designers</h1>
                            <div style="display: flex; gap: 10px;">
                                <button class="btn btn-secondary btn-sm" onclick="showJoinModal('standard')"><i class="fas fa-user-plus"></i> Add Standard</button>
                                <button class="btn btn-primary btn-sm" style="background: linear-gradient(135deg, var(--accent-gold), #ff8c00); border-color: var(--accent-gold);" onclick="showJoinModal('premium')"><i class="fas fa-crown"></i> Add Premium</button>
                            </div>
                        </div>
                        
                        <!-- Alphabet Filter (Admin) -->
                        ${renderAlphabetFilter(currentAdminDesignerLetter, 'loadAdminPhotographers')}
                        
                        <!-- Stats Summary -->
                        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 15px; margin-bottom: 25px;">
                            <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 15px; text-align: center;">
                                <div style="font-size: 28px; font-weight: 700; color: var(--white);">${photographers.length}</div>
                                <div style="font-size: 12px; color: rgba(255,255,255,0.5);">Total Designers</div>
                            </div>
                            <div style="background: linear-gradient(135deg, rgba(255,215,0,0.05), rgba(255,165,0,0.02)); border: 1px solid rgba(255,215,0,0.2); border-radius: 12px; padding: 15px; text-align: center;">
                                <div style="font-size: 28px; font-weight: 700; color: var(--accent-gold);"><i class="fas fa-crown" style="font-size: 20px; margin-right: 8px;"></i>${premiumCount}</div>
                                <div style="font-size: 12px; color: var(--accent-gold);">Premium Designers</div>
                            </div>
                            <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 15px; text-align: center;">
                                <div style="font-size: 28px; font-weight: 700; color: rgba(255,255,255,0.7);">${standardCount}</div>
                                <div style="font-size: 12px; color: rgba(255,255,255,0.5);">Standard Designers</div>
                            </div>
                        </div>
                        
                        <div class="admin-table-container">
                            <table class="admin-table">
                                <thead>
                                    <tr><th>Designer</th><th>Plan</th><th>Contact</th><th>Albums</th><th>Status</th><th>Actions</th></tr>
                                </thead>
                                <tbody>
                                    ${photographers.map(p => `
                                        <tr style="${p.plan === 'premium' ? 'background: linear-gradient(90deg, rgba(255,215,0,0.03), transparent);' : ''}">
                                            <td>
                                                <div style="display: flex; align-items: center; gap: 12px;">
                                                    <div style="width: 45px; height: 45px; border-radius: 50%; overflow: hidden; background: linear-gradient(135deg, ${p.plan === 'premium' ? 'var(--accent-gold), #ff8c00' : 'var(--primary-red), var(--accent-gold)'}); border: 2px solid ${p.plan === 'premium' ? 'var(--accent-gold)' : 'transparent'};">
                                                        ${p.profilePhoto ? `<img src="${p.profilePhoto}" style="width: 100%; height: 100%; object-fit: cover;">` : `<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-weight: 700;">${p.name.charAt(0)}</div>`}
                                                    </div>
                                                    <div>
                                                        <div style="display: flex; align-items: center; gap: 8px;">
                                                            ${p.name}
                                                            ${p.plan === 'premium' ? '<i class="fas fa-crown" style="color: var(--accent-gold); font-size: 12px;"></i>' : ''}
                                                        </div>
                                                        <div style="font-size: 11px; color: rgba(255,255,255,0.4);">${p.specialty || ''}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td>
                                                ${p.plan === 'premium' ?
                        `<span style="background: linear-gradient(135deg, var(--accent-gold), #ff8c00); color: black; padding: 4px 10px; border-radius: 20px; font-size: 10px; font-weight: 700; display: inline-flex; align-items: center; gap: 4px;"><i class="fas fa-crown"></i> PREMIUM</span>` :
                        `<span style="background: rgba(255,255,255,0.1); color: rgba(255,255,255,0.6); padding: 4px 10px; border-radius: 20px; font-size: 10px; font-weight: 600;">STANDARD</span>`
                    }
                                            </td>
                                            <td>${p.email}<br><small style="color: rgba(255,255,255,0.5);">${p.phone || 'N/A'}</small></td>
                                            <td>${p.albums?.length || 0} albums</td>
                                            <td><span class="status-badge ${p.approved === true ? 'status-active' : 'status-pending'}">${p.approved === true ? 'Approved' : 'Pending'}</span></td>
                                            <td>
                                                <div class="action-btns" style="display: flex; gap: 8px;">
                                                    <button class="btn btn-secondary btn-sm" onclick="viewProfile('${p.id}')" title="View Profile"><i class="fas fa-eye"></i></button>
                                                    <button class="btn btn-info btn-sm" onclick="editPhotographer('${p.id}')" title="Edit Profile"><i class="fas fa-edit"></i></button>
                                                    ${p.plan !== 'premium' ? `<button class="btn btn-sm" style="background: var(--accent-gold); color: black; border-color: var(--accent-gold);" onclick="upgradeToPremium('${p.id}')" title="Upgrade to Premium"><i class="fas fa-crown"></i></button>` : `<button class="btn btn-sm" style="background: rgba(255,255,255,0.1);" onclick="downgradeToStandard('${p.id}')" title="Downgrade to Standard"><i class="fas fa-user"></i></button>`}
                                                    <button class="btn btn-danger btn-sm" onclick="deletePhotographer('${p.id}')" title="Delete Profile"><i class="fas fa-trash"></i></button>
                                                </div>
                                            </td>
                                        </tr>
                                    `).join('')}
                                </tbody>
                            </table>
                        </div>
                    </main>
                </div>
            `;
            }

            async function deletePhotographer(id) {
                if (!confirm('Are you sure you want to delete this designer?')) return;
                try {
                    await db.collection('photographers').doc(id).delete();
                    cache.photographers = cache.photographers.filter(p => p.id !== id);
                    showToast('Designer deleted', 'success');
                    loadAdminPhotographers();
                } catch (error) {
                    showToast('Error deleting designer', 'error');
                }
            }

            async function upgradeToPremium(id) {
                if (!confirm('Upgrade this designer to Premium? They will get premium benefits.')) return;
                try {
                    await db.collection('photographers').doc(id).update({ plan: 'premium' });
                    const p = cache.photographers.find(x => x.id === id);
                    if (p) p.plan = 'premium';
                    showToast('Designer upgraded to Premium! 👑', 'success');
                    loadAdminPhotographers();
                } catch (error) {
                    showToast('Error upgrading designer: ' + error.message, 'error');
                }
            }

            async function downgradeToStandard(id) {
                if (!confirm('Downgrade this designer to Standard? They will lose premium benefits.')) return;
                try {
                    await db.collection('photographers').doc(id).update({ plan: 'standard' });
                    const p = cache.photographers.find(x => x.id === id);
                    if (p) p.plan = 'standard';
                    showToast('Designer downgraded to Standard', 'success');
                    loadAdminPhotographers();
                } catch (error) {
                    showToast('Error downgrading designer: ' + error.message, 'error');
                }
            }

            function editPhotographer(id) {
                const p = cache.photographers.find(x => x.id === id);
                if (!p) return;

                const modal = document.createElement('div');
                modal.className = 'modal-overlay';
                modal.style.display = 'flex';
                modal.innerHTML = `
                <div class="modal-content" style="max-width: 550px;">
                    <button class="close-modal" onclick="this.parentElement.parentElement.remove()"><i class="fas fa-times"></i></button>
                    <div class="modal-scroll-area">
                        <div class="modal-header">
                            <h2 class="modal-title">Edit Photographer</h2>
                            <p class="modal-subtitle">Update ${p.name}'s profile</p>
                        </div>
                        <form id="editPhotographerForm">
                            <div class="form-group">
                                <label class="form-label">Profile Photo</label>
                                <div class="profile-upload" id="editProfileUploadZone" onclick="document.getElementById('editProfileInput').click()" style="width: 100px; height: 100px; margin: 0 auto;">
                                    ${p.profilePhoto ? `<img src="${p.profilePhoto}" style="width: 100%; height: 100%; object-fit: cover;">` : `<i class="fas fa-camera" style="font-size: 28px; color: var(--primary-red);"></i>`}
                                    <input type="file" id="editProfileInput" class="file-input" accept="image/*" onchange="handleEditProfileUpload(event)">
                                </div>
                                <div style="display: flex; justify-content: center; gap: 10px; margin-top: 10px;">
                                    <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('editProfileInput').click()">
                                        <i class="fas fa-edit"></i> Change
                                    </button>
                                    <button type="button" class="btn btn-danger btn-sm" onclick="removeEditProfilePhoto()">
                                        <i class="fas fa-trash"></i> Remove
                                    </button>
                                </div>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                                <div class="form-group">
                                    <label class="form-label">Full Name</label>
                                    <input type="text" class="form-control" id="editName" value="${p.name}" required>
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Phone</label>
                                    <input type="tel" class="form-control" id="editPhone" value="${p.phone || ''}">
                                </div>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Email ${isAdmin(currentUser?.email) ? '' : '(Read Only)'}</label>
                                <input type="email" class="form-control" id="editEmail" value="${p.email}" ${isAdmin(currentUser?.email) ? '' : 'readonly style="opacity: 0.6;"'}>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                                <div class="form-group">
                                    <label class="form-label">Specialty</label>
                                    <select class="form-control" id="editSpecialty">
                                        <option ${p.specialty === 'Wedding Photography' ? 'selected' : ''}>Wedding Photography</option>
                                        <option ${p.specialty === 'Fashion Photography' ? 'selected' : ''}>Fashion Photography</option>
                                        <option ${p.specialty === 'Portrait Photography' ? 'selected' : ''}>Portrait Photography</option>
                                        <option ${p.specialty === 'Event Photography' ? 'selected' : ''}>Event Photography</option>
                                        <option ${p.specialty === 'Product Photography' ? 'selected' : ''}>Product Photography</option>
                                    </select>
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Experience</label>
                                    <input type="text" class="form-control" id="editExp" value="${p.experience || ''}">
                                </div>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Address</label>
                                <textarea class="form-control" id="editBio" rows="3">${p.bio || ''}</textarea>
                            </div>
                        </form>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-primary" onclick="savePhotographerEdit('${p.id}')" style="width: 100%;">
                            <i class="fas fa-save"></i> Save Changes
                        </button>
                    </div>
                </div>
            `;
                // Store current profile photo for editing
                window.editTempProfilePhoto = p.profilePhoto;
                document.body.appendChild(modal);
            }

            function handleEditProfileUpload(e) {
                const file = e.target.files[0];
                if (!file) return;
                if (file.size > 4 * 1024 * 1024) { showToast('Image too large (max 4MB)', 'error'); return; }
                const reader = new FileReader();
                reader.onload = (event) => {
                    window.editTempProfilePhoto = event.target.result;
                    const zone = document.getElementById('editProfileUploadZone');
                    zone.innerHTML = `<img src="${event.target.result}" style="width: 100%; height: 100%; object-fit: cover;"><input type="file" id="editProfileInput" class="file-input" accept="image/*" onchange="handleEditProfileUpload(event)">`;
                    showToast('Photo updated', 'success');
                };
                reader.readAsDataURL(file);
            }

            function removeEditProfilePhoto() {
                window.editTempProfilePhoto = null;
                const zone = document.getElementById('editProfileUploadZone');
                zone.innerHTML = `<i class="fas fa-camera" style="font-size: 28px; color: var(--primary-red);"></i><input type="file" id="editProfileInput" class="file-input" accept="image/*" onchange="handleEditProfileUpload(event)">`;
                showToast('Photo removed', 'info');
            }

            async function savePhotographerEdit(id) {
                const name = document.getElementById('editName').value;
                const phone = document.getElementById('editPhone').value;
                const email = document.getElementById('editEmail').value;
                const specialty = document.getElementById('editSpecialty').value;
                const experience = document.getElementById('editExp').value;
                const bio = document.getElementById('editBio').value;

                if (!name) { showToast('Name is required', 'error'); return; }
                if (!email) { showToast('Email is required', 'error'); return; }

                try {
                    const updateData = {
                        name, phone, email, specialty, experience, bio,
                        profilePhoto: window.editTempProfilePhoto || null,
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    };

                    await db.collection('photographers').doc(id).update(updateData);

                    // Update cache
                    const p = cache.photographers.find(x => x.id === id);
                    if (p) {
                        Object.assign(p, updateData);
                    }

                    document.querySelector('.modal-overlay').remove();
                    showToast('Photographer updated successfully!', 'success');
                    loadAdminPhotographers();
                } catch (error) {
                    showToast('Error updating photographer: ' + error.message, 'error');
                }
            }

            let currentAdminLabLetter = 'All';

            async function loadAdminPrintingLabs(letter = currentAdminLabLetter) {
                currentAdminLabLetter = letter;
                let printingLabs = await getCachedData('printingLabs');

                // Filter by letter
                if (letter !== 'All') {
                    printingLabs = printingLabs.filter(l => l.name.toUpperCase().startsWith(letter));
                }

                // Sort Alphabetically
                printingLabs.sort((a, b) => a.name.localeCompare(b.name));

                document.getElementById('app').innerHTML = `
                <div class="dashboard-container">
                    <aside class="sidebar">
                        <div class="sidebar-logo" style="color: var(--accent-gold);"><i class="fas fa-crown"></i> Admin Panel</div>
                        <ul class="nav-menu">
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminDashboard()"><i class="fas fa-tachometer-alt"></i> Overview</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminApprovals()"><i class="fas fa-user-check"></i> Approvals</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPhotographers()"><i class="fas fa-palette"></i> Designers</a></li>
                            <li class="nav-item"><a class="nav-link active"><i class="fas fa-print"></i> Printing Labs</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminBookings()"><i class="fas fa-calendar-check"></i> Bookings</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPrintOrders()"><i class="fas fa-shopping-cart"></i> Orders</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadWebsite()"><i class="fas fa-home"></i> Back to Home</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="logout()"><i class="fas fa-sign-out-alt"></i> Logout</a></li>
                        </ul>
                    </aside>
                    <main class="main-content">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 30px;">
                            <h1 class="page-title" style="margin: 0;">Manage Printing Labs</h1>
                            <button class="btn btn-primary btn-sm" onclick="showJoinPrintingLabModal()"><i class="fas fa-plus"></i> Add Printing Lab</button>
                        </div>
                        
                        <!-- Alphabet Filter (Admin) -->
                        ${renderAlphabetFilter(currentAdminLabLetter, 'loadAdminPrintingLabs')}

                        <div class="admin-table-container">
                            <table class="admin-table">
                                <thead>
                                    <tr><th>Lab Name</th><th>Contact</th><th>Samples</th><th>Status</th><th>Actions</th></tr>
                                </thead>
                                <tbody>
                                    ${printingLabs.map(lab => `
                                        <tr>
                                            <td>
                                                <div style="display: flex; align-items: center; gap: 12px;">
                                                    <div style="width: 45px; height: 45px; border-radius: 50%; overflow: hidden; background: linear-gradient(135deg, var(--blue), #2980b9);">
                                                        ${lab.profilePhoto ? `<img src="${lab.profilePhoto}" style="width: 100%; height: 100%; object-fit: cover;">` : `<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-weight: 700;">${lab.name.charAt(0)}</div>`}
                                                    </div>
                                                    <div>${lab.name}</div>
                                                </div>
                                            </td>
                                            <td>${lab.email}<br><small style="color: rgba(255,255,255,0.5);">${lab.phone || 'N/A'}</small></td>
                                            <td>${lab.samples?.length || 0} samples</td>
                                            <td><span class="status-badge ${lab.approved === true ? 'status-active' : 'status-pending'}">${lab.approved === true ? 'Approved' : 'Pending'}</span></td>
                                            <td>
                                                <div class="action-btns" style="display: flex; gap: 8px;">
                                                    <button class="btn btn-secondary btn-sm" onclick="viewPrintingLabProfile('${lab.id}')" title="View Profile"><i class="fas fa-eye"></i></button>
                                                    <button class="btn btn-info btn-sm" onclick="editPrintingLab('${lab.id}')" title="Edit Profile"><i class="fas fa-edit"></i></button>
                                                    <button class="btn btn-danger btn-sm" onclick="deletePrintingLab('${lab.id}')" title="Delete Profile"><i class="fas fa-trash"></i></button>
                                                </div>
                                            </td>
                                        </tr>
                                    `).join('') || '<tr><td colspan="5" style="text-align: center; padding: 40px; color: rgba(255,255,255,0.5);">No printing labs yet</td></tr>'}
                                </tbody>
                            </table>
                        </div>
                    </main>
                </div>
            `;
            }

            async function deletePrintingLab(id) {
                if (!confirm('Are you sure you want to delete this printing lab?')) return;
                try {
                    await db.collection('printingLabs').doc(id).delete();
                    cache.printingLabs = cache.printingLabs.filter(l => l.id !== id);
                    showToast('Printing lab deleted', 'success');
                    loadAdminPrintingLabs();
                } catch (error) {
                    showToast('Error deleting printing lab', 'error');
                }
            }

            function editPrintingLab(id) {
                const lab = cache.printingLabs.find(x => x.id === id);
                if (!lab) return;

                const modal = document.createElement('div');
                modal.className = 'modal-overlay';
                modal.style.display = 'flex';
                modal.innerHTML = `
                <div class="modal-content" style="max-width: 550px;">
                    <button class="close-modal" onclick="this.parentElement.parentElement.remove()"><i class="fas fa-times"></i></button>
                    <div class="modal-scroll-area">
                        <div class="modal-header">
                            <h2 class="modal-title">Edit Printing Lab</h2>
                            <p class="modal-subtitle">Update ${lab.name}'s profile</p>
                        </div>
                        <form id="editLabForm">
                            <div class="form-group">
                                <label class="form-label">Lab Photo/Logo</label>
                                <div class="profile-upload" id="editLabUploadZone" onclick="document.getElementById('editLabInput').click()" style="width: 100px; height: 100px; margin: 0 auto;">
                                    ${lab.profilePhoto ? `<img src="${lab.profilePhoto}" style="width: 100%; height: 100%; object-fit: cover;">` : `<i class="fas fa-print" style="font-size: 28px; color: var(--blue);"></i>`}
                                    <input type="file" id="editLabInput" class="file-input" accept="image/*" onchange="handleEditLabUpload(event)">
                                </div>
                                <div style="display: flex; justify-content: center; gap: 10px; margin-top: 10px;">
                                    <button type="button" class="btn btn-secondary btn-sm" onclick="document.getElementById('editLabInput').click()">
                                        <i class="fas fa-edit"></i> Change
                                    </button>
                                    <button type="button" class="btn btn-danger btn-sm" onclick="removeEditLabPhoto()">
                                        <i class="fas fa-trash"></i> Remove
                                    </button>
                                </div>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                                <div class="form-group">
                                    <label class="form-label">Lab Name</label>
                                    <input type="text" class="form-control" id="editLabName" value="${lab.name}" required>
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Phone</label>
                                    <input type="tel" class="form-control" id="editLabPhone" value="${lab.phone || ''}">
                                </div>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Email ${isAdmin(currentUser?.email) ? '' : '(Read Only)'}</label>
                                <input type="email" class="form-control" id="editLabEmail" value="${lab.email}" ${isAdmin(currentUser?.email) ? '' : 'readonly style="opacity: 0.6;"'}>
                            </div>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                                <div class="form-group">
                                    <label class="form-label">Specialty</label>
                                    <select class="form-control" id="editLabSpecialty">
                                        <option ${lab.specialty === 'Album Printing' ? 'selected' : ''}>Album Printing</option>
                                        <option ${lab.specialty === 'Photo Books' ? 'selected' : ''}>Photo Books</option>
                                        <option ${lab.specialty === 'Canvas Prints' ? 'selected' : ''}>Canvas Prints</option>
                                        <option ${lab.specialty === 'Large Format' ? 'selected' : ''}>Large Format</option>
                                        <option ${lab.specialty === 'All Services' ? 'selected' : ''}>All Services</option>
                                    </select>
                                </div>
                                <div class="form-group">
                                    <label class="form-label">Experience</label>
                                    <input type="text" class="form-control" id="editLabExp" value="${lab.experience || ''}">
                                </div>
                            </div>
                            <div class="form-group">
                                <label class="form-label">Services (comma separated)</label>
                                <input type="text" class="form-control" id="editLabServices" value="${(lab.services || []).join(', ')}">
                            </div>
                            <div class="form-group">
                                <label class="form-label">Address</label>
                                <textarea class="form-control" id="editLabBio" rows="3">${lab.bio || ''}</textarea>
                            </div>
                        </form>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-info" onclick="savePrintingLabEdit('${lab.id}')" style="width: 100%;">
                            <i class="fas fa-save"></i> Save Changes
                        </button>
                    </div>
                </div>
            `;
                window.editTempLabPhoto = lab.profilePhoto;
                document.body.appendChild(modal);
            }

            function handleEditLabUpload(e) {
                const file = e.target.files[0];
                if (!file) return;
                if (file.size > 4 * 1024 * 1024) { showToast('Image too large (max 4MB)', 'error'); return; }
                const reader = new FileReader();
                reader.onload = (event) => {
                    window.editTempLabPhoto = event.target.result;
                    const zone = document.getElementById('editLabUploadZone');
                    zone.innerHTML = `<img src="${event.target.result}" style="width: 100%; height: 100%; object-fit: cover;"><input type="file" id="editLabInput" class="file-input" accept="image/*" onchange="handleEditLabUpload(event)">`;
                    showToast('Photo updated', 'success');
                };
                reader.readAsDataURL(file);
            }

            function removeEditLabPhoto() {
                window.editTempLabPhoto = null;
                const zone = document.getElementById('editLabUploadZone');
                zone.innerHTML = `<i class="fas fa-print" style="font-size: 28px; color: var(--blue);"></i><input type="file" id="editLabInput" class="file-input" accept="image/*" onchange="handleEditLabUpload(event)">`;
                showToast('Photo removed', 'info');
            }

            async function savePrintingLabEdit(id) {
                const name = document.getElementById('editLabName').value;
                const phone = document.getElementById('editLabPhone').value;
                const email = document.getElementById('editLabEmail').value;
                const specialty = document.getElementById('editLabSpecialty').value;
                const experience = document.getElementById('editLabExp').value;
                const servicesStr = document.getElementById('editLabServices').value;
                const bio = document.getElementById('editLabBio').value;

                if (!name) { showToast('Lab name is required', 'error'); return; }
                if (!email) { showToast('Email is required', 'error'); return; }

                const services = servicesStr ? servicesStr.split(',').map(s => s.trim()) : [];

                try {
                    const updateData = {
                        name, phone, email, specialty, experience, services, bio,
                        profilePhoto: window.editTempLabPhoto || null,
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    };

                    await db.collection('printingLabs').doc(id).update(updateData);

                    const lab = cache.printingLabs.find(x => x.id === id);
                    if (lab) {
                        Object.assign(lab, updateData);
                    }

                    document.querySelector('.modal-overlay').remove();
                    showToast('Printing lab updated successfully!', 'success');
                    loadAdminPrintingLabs();
                } catch (error) {
                    showToast('Error updating printing lab: ' + error.message, 'error');
                }
            }

            // Global search state for bookings
            let bookingSearchQuery = '';

            async function loadAdminBookings(searchQuery = '') {
                bookingSearchQuery = searchQuery;
                let bookings = await getCachedData('bookings');
                const photographers = await getCachedData('photographers');

                // Filter out bookings with empty/invalid IDs
                bookings = bookings.filter(b => b.id && b.id.length > 0);

                // Apply search filter if provided
                if (searchQuery && searchQuery.trim()) {
                    const query = searchQuery.toLowerCase().trim();
                    bookings = bookings.filter(b => {
                        const bookingId = (b.bookingId || b.id || '').toLowerCase();
                        const clientName = (b.clientName || '').toLowerCase();
                        const clientEmail = (b.clientEmail || '').toLowerCase();
                        const clientPhone = (b.clientPhone || '').toLowerCase();
                        const photographerName = (b.photographerName || '').toLowerCase();
                        return bookingId.includes(query) ||
                            clientName.includes(query) ||
                            clientEmail.includes(query) ||
                            clientPhone.includes(query) ||
                            photographerName.includes(query);
                    });
                }

                document.getElementById('app').innerHTML = `
                <div class="dashboard-container">
                    <aside class="sidebar">
                        <div class="sidebar-logo" style="color: var(--accent-gold);"><i class="fas fa-crown"></i> Admin Panel</div>
                        <ul class="nav-menu">
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminDashboard()"><i class="fas fa-tachometer-alt"></i> Overview</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminApprovals()"><i class="fas fa-user-check"></i> Approvals</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPhotographers()"><i class="fas fa-palette"></i> Designers</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPrintingLabs()"><i class="fas fa-print"></i> Printing Labs</a></li>
                            <li class="nav-item"><a class="nav-link active"><i class="fas fa-calendar-check"></i> Bookings</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPrintOrders()"><i class="fas fa-shopping-cart"></i> Orders</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadWebsite()"><i class="fas fa-home"></i> Back to Home</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="logout()"><i class="fas fa-sign-out-alt"></i> Logout</a></li>
                        </ul>
                    </aside>
                    <main class="main-content">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 25px; flex-wrap: wrap; gap: 15px;">
                            <h1 class="page-title" style="margin: 0;">Designer Bookings</h1>
                            <div style="display: flex; gap: 10px; align-items: center;">
                                <div style="position: relative;">
                                    <input type="text" id="bookingSearchInput" placeholder="Search by ID, Name, Phone..." 
                                        value="${searchQuery}" 
                                        onkeyup="if(event.key==='Enter') searchBookings()"
                                        style="padding: 10px 15px 10px 40px; border-radius: 25px; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.05); color: white; width: 280px; font-size: 13px;">
                                    <i class="fas fa-search" style="position: absolute; left: 15px; top: 50%; transform: translateY(-50%); color: rgba(255,255,255,0.4);"></i>
                                </div>
                                <button class="btn btn-primary btn-sm" onclick="searchBookings()" style="border-radius: 25px;">
                                    <i class="fas fa-search"></i> Search
                                </button>
                                ${searchQuery ? `<button class="btn btn-secondary btn-sm" onclick="loadAdminBookings('')" style="border-radius: 25px;">
                                    <i class="fas fa-times"></i> Clear
                                </button>` : ''}
                            </div>
                        </div>
                        
                        ${searchQuery ? `<div style="margin-bottom: 15px; padding: 10px 15px; background: rgba(255,193,7,0.1); border-radius: 10px; color: #ffc107; font-size: 13px;">
                            <i class="fas fa-filter"></i> Showing results for: <strong>"${searchQuery}"</strong> (${bookings.length} found)
                        </div>` : ''}
                        
                        <div class="admin-table-container">
                            <table class="admin-table">
                                <thead>
                                    <tr><th>Booking ID</th><th>Photographer Details</th><th>Client Details</th><th>Payment</th><th>Status</th><th>Amount</th><th>Actions</th></tr>
                                </thead>
                                <tbody>
                                    ${bookings.map(b => {
                    const photographer = photographers.find(p => p.id === b.photographerId);
                    const uniqueBookingId = b.bookingId || b.id;
                    return `
                                            <tr>
                                                <td>
                                                    <div style="display: flex; flex-direction: column; gap: 4px;">
                                                        <div style="display: flex; align-items: center; gap: 6px;">
                                                            <code style="color: var(--accent-gold); font-size: 12px; font-weight: 700; background: rgba(255,215,0,0.1); padding: 4px 8px; border-radius: 6px;">${uniqueBookingId.toUpperCase()}</code>
                                                            <button onclick="copyToClipboard('${uniqueBookingId.toUpperCase()}')" style="background: none; border: none; color: rgba(255,255,255,0.5); cursor: pointer; padding: 2px;" title="Copy Booking ID"><i class="far fa-copy"></i></button>
                                                        </div>
                                                        <small style="color: rgba(255,255,255,0.4); font-size: 10px;"><i class="fas fa-clock" style="margin-right: 3px;"></i>${b.date || 'N/A'}</small>
                                                    </div>
                                                </td>
                                                <td>
                                                    <div style="display: flex; align-items: center; gap: 10px;">
                                                        <div style="width: 40px; height: 40px; border-radius: 50%; overflow: hidden; background: linear-gradient(135deg, var(--primary-red), var(--accent-gold)); flex-shrink: 0;">
                                                            ${photographer?.profilePhoto ? `<img src="${photographer.profilePhoto}" style="width: 100%; height: 100%; object-fit: cover;">` : `<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-weight: 700;">${(photographer?.name || 'U').charAt(0)}</div>`}
                                                        </div>
                                                        <div>
                                                            <div style="font-weight: 600;">${photographer?.name || b.photographerName || 'Unknown'}</div>
                                                            <div style="font-size: 11px; color: rgba(255,255,255,0.5);">${photographer?.specialty || 'Designer'}</div>
                                                            <div style="font-size: 10px; color: rgba(255,255,255,0.4);">${photographer?.email || b.photographerEmail || ''}</div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td>
                                                    <div style="line-height: 1.5;">
                                                        <div style="font-weight: 600; color: white;">${b.clientName || 'N/A'}</div>
                                                        <div style="font-size: 11px; color: rgba(255,255,255,0.6);"><i class="fas fa-envelope" style="width: 14px; margin-right: 3px;"></i>${b.clientEmail || 'N/A'}</div>
                                                        <div style="font-size: 11px; color: rgba(255,255,255,0.6);"><i class="fas fa-phone" style="width: 14px; margin-right: 3px;"></i>${b.clientPhone || 'N/A'}</div>
                                                        ${b.message ? `<div style="font-size: 10px; color: var(--accent-gold); margin-top: 4px; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${b.message}"><i class="fas fa-map-marker-alt" style="margin-right: 3px;"></i>${b.message}</div>` : ''}
                                                    </div>
                                                </td>
                                                <td>
                                                    <div style="font-size: 13px; font-weight: 600; color: var(--green); margin-bottom: 4px;">${b.paymentStats || 'Pending'}</div>
                                                    ${b.paymentProof ? `<button class="btn btn-secondary btn-sm" style="padding: 2px 8px; font-size: 10px;" onclick="viewPaymentProof('${b.paymentProof}')"><i class="fas fa-image"></i> View Proof</button>` : '<span style="color: rgba(255,255,255,0.3); font-size: 11px;">No Proof</span>'}
                                                </td>
                                                <td><span class="status-badge ${b.status === 'confirmed' ? 'status-active' : b.status === 'pending' ? 'status-pending' : 'status-suspended'}">${b.status || 'Pending'}</span></td>
                                                <td style="color: var(--green); font-weight: 600;">₹${(b.price || 0).toLocaleString()}</td>
                                                <td>
                                                    <div class="action-btns" style="display: flex; gap: 5px; flex-wrap: wrap;">
                                                        <button class="btn btn-secondary btn-sm" onclick="viewBookingDetails('${b.id}')" title="View Details"><i class="fas fa-eye"></i></button>
                                                        ${b.status !== 'confirmed' ? `<button class="btn btn-success btn-sm" onclick="updateBookingStatus('${b.id}', 'confirmed')" title="Confirm Booking"><i class="fas fa-check"></i></button>` : ''}
                                                        <button class="btn btn-danger btn-sm" onclick="deleteBooking('${b.id}')" title="Delete"><i class="fas fa-trash"></i></button>
                                                    </div>
                                                </td>
                                            </tr>
                                        `;
                }).join('') || '<tr><td colspan="7" style="text-align: center; padding: 40px; color: rgba(255,255,255,0.5);">No bookings found</td></tr>'}
                                </tbody>
                            </table>
                        </div>
                    </main>
                </div>
            `;
            }

            function searchBookings() {
                const query = document.getElementById('bookingSearchInput').value;
                loadAdminBookings(query);
            }

            function viewPaymentProof(proofData) {
                const modal = document.createElement('div');
                modal.className = 'modal-overlay';
                modal.style.display = 'flex';
                modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
                modal.innerHTML = `
                <div style="background: #111; border-radius: 16px; padding: 20px; max-width: 500px; width: 90%; position: relative;">
                    <button onclick="this.parentElement.parentElement.remove()" style="position: absolute; top: 10px; right: 10px; width: 32px; height: 32px; background: rgba(255,255,255,0.1); border: none; color: white; border-radius: 50%; cursor: pointer;"><i class="fas fa-times"></i></button>
                    <h3 style="margin-bottom: 15px;"><i class="fas fa-receipt" style="color: var(--green);"></i> Payment Proof</h3>
                    <img src="${proofData}" style="width: 100%; border-radius: 8px;">
                </div>
            `;
                document.body.appendChild(modal);
            }

            async function viewBookingDetails(bookingId) {
                const bookings = await getCachedData('bookings');
                const photographers = await getCachedData('photographers');
                const b = bookings.find(x => x.id === bookingId);
                if (!b) { showToast('Booking not found', 'error'); return; }

                const photographer = photographers.find(p => p.id === b.photographerId);
                const uniqueBookingId = b.bookingId || b.id;

                const modal = document.createElement('div');
                modal.className = 'modal-overlay';
                modal.style.display = 'flex';
                modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
                modal.innerHTML = `
                <div style="background: #111; border-radius: 20px; max-width: 600px; width: 95%; max-height: 90vh; overflow-y: auto; border: 1px solid var(--light-gray); position: relative; padding: 30px;">
                    <button onclick="this.parentElement.parentElement.remove()" style="position: absolute; top: 15px; right: 15px; width: 36px; height: 36px; background: rgba(255,255,255,0.1); border: none; color: white; border-radius: 50%; cursor: pointer;"><i class="fas fa-times"></i></button>
                    
                    <div style="text-align: center; margin-bottom: 25px;">
                        <div style="background: linear-gradient(135deg, rgba(255,215,0,0.1), rgba(255,165,0,0.05)); padding: 12px 20px; border-radius: 25px; display: inline-block; border: 1px solid rgba(255,215,0,0.3);">
                            <span style="font-size: 11px; color: rgba(255,255,255,0.5);">BOOKING ID</span><br>
                            <div style="display: flex; align-items: center; gap: 10px; justify-content: center;">
                                <span style="font-size: 18px; font-weight: 700; color: var(--accent-gold);">${uniqueBookingId.toUpperCase()}</span>
                                <button onclick="copyToClipboard('${uniqueBookingId.toUpperCase()}')" style="background: rgba(255,215,0,0.2); border: none; color: var(--accent-gold); cursor: pointer; padding: 5px 10px; border-radius: 6px; font-size: 12px;"><i class="far fa-copy"></i> Copy</button>
                            </div>
                        </div>
                    </div>
                    
                    <h2 style="text-align: center; margin-bottom: 5px;">Booking Details</h2>
                    <p style="text-align: center; color: rgba(255,255,255,0.5); font-size: 13px; margin-bottom: 25px;">Created: ${b.createdAt?.toDate ? b.createdAt.toDate().toLocaleString() : 'N/A'}</p>
                    
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 25px;">
                        <!-- Photographer Section -->
                        <div style="background: rgba(255,46,77,0.05); border: 1px solid rgba(255,46,77,0.2); border-radius: 16px; padding: 20px;">
                            <h4 style="color: var(--primary-red); margin-bottom: 15px; font-size: 13px; text-transform: uppercase; letter-spacing: 1px;"><i class="fas fa-palette" style="margin-right: 6px;"></i>Designer</h4>
                            <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 12px;">
                                <div style="width: 50px; height: 50px; border-radius: 50%; overflow: hidden; background: linear-gradient(135deg, var(--primary-red), var(--accent-gold)); border: 2px solid var(--primary-red);">
                                    ${photographer?.profilePhoto ? `<img src="${photographer.profilePhoto}" style="width: 100%; height: 100%; object-fit: cover;">` : `<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 20px;">${(photographer?.name || 'U').charAt(0)}</div>`}
                                </div>
                                <div>
                                    <div style="font-weight: 600; font-size: 15px;">${photographer?.name || b.photographerName || 'Unknown'}</div>
                                    <div style="font-size: 12px; color: var(--primary-red);">${photographer?.specialty || 'Designer'}</div>
                                </div>
                            </div>
                            <div style="font-size: 12px; line-height: 1.8; color: rgba(255,255,255,0.6);">
                                <div><i class="fas fa-envelope" style="width: 16px;"></i> ${photographer?.email || b.photographerEmail || 'N/A'}</div>
                                <div><i class="fas fa-phone" style="width: 16px;"></i> ${photographer?.phone || 'N/A'}</div>
                            </div>
                        </div>
                        
                        <!-- Client Section -->
                        <div style="background: rgba(52,152,219,0.05); border: 1px solid rgba(52,152,219,0.2); border-radius: 16px; padding: 20px;">
                            <h4 style="color: var(--blue); margin-bottom: 15px; font-size: 13px; text-transform: uppercase; letter-spacing: 1px;"><i class="fas fa-user" style="margin-right: 6px;"></i>Client</h4>
                            <div style="font-weight: 600; font-size: 15px; margin-bottom: 12px;">${b.clientName || 'N/A'}</div>
                            <div style="font-size: 12px; line-height: 1.8; color: rgba(255,255,255,0.6);">
                                <div><i class="fas fa-envelope" style="width: 16px;"></i> ${b.clientEmail || 'N/A'}</div>
                                <div><i class="fas fa-phone" style="width: 16px;"></i> ${b.clientPhone || 'N/A'}</div>
                                <div><i class="fas fa-calendar" style="width: 16px;"></i> ${b.date || 'N/A'}</div>
                            </div>
                        </div>
                    </div>
                    
                    ${b.message ? `<div style="background: rgba(255,255,255,0.03); border-radius: 12px; padding: 15px; margin-bottom: 20px;">
                        <h4 style="font-size: 13px; color: rgba(255,255,255,0.5); margin-bottom: 8px;"><i class="fas fa-map-marker-alt" style="margin-right: 6px;"></i>Address</h4>
                        <p style="color: white; font-size: 14px; margin: 0;">${b.message}</p>
                    </div>` : ''}
                    
                    <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 15px; margin-bottom: 20px;">
                        <div style="background: rgba(0,210,106,0.1); border-radius: 12px; padding: 15px; text-align: center;">
                            <div style="font-size: 22px; font-weight: 700; color: var(--green);">₹${(b.price || 0).toLocaleString()}</div>
                            <div style="font-size: 11px; color: rgba(255,255,255,0.5);">Total Amount</div>
                        </div>
                        <div style="background: rgba(255,193,7,0.1); border-radius: 12px; padding: 15px; text-align: center;">
                            <div style="font-size: 16px; font-weight: 600; color: #ffc107;">${b.paymentStats || 'Pending'}</div>
                            <div style="font-size: 11px; color: rgba(255,255,255,0.5);">Payment Status</div>
                        </div>
                        <div style="background: ${b.status === 'confirmed' ? 'rgba(0,210,106,0.1)' : 'rgba(255,193,7,0.1)'}; border-radius: 12px; padding: 15px; text-align: center;">
                            <div style="font-size: 16px; font-weight: 600; color: ${b.status === 'confirmed' ? 'var(--green)' : '#ffc107'};">${(b.status || 'Pending').toUpperCase()}</div>
                            <div style="font-size: 11px; color: rgba(255,255,255,0.5);">Booking Status</div>
                        </div>
                    </div>
                    
                    ${b.paymentProof ? `<div style="margin-bottom: 20px;">
                        <h4 style="font-size: 13px; color: rgba(255,255,255,0.5); margin-bottom: 10px;"><i class="fas fa-receipt" style="margin-right: 6px;"></i>Payment Proof</h4>
                        <img src="${b.paymentProof}" style="width: 100%; max-height: 200px; object-fit: contain; border-radius: 12px; border: 1px solid rgba(255,255,255,0.1);">
                    </div>` : ''}
                    
                    <div style="display: flex; gap: 10px; justify-content: center;">
                        ${b.status !== 'confirmed' ? `<button class="btn btn-success" onclick="updateBookingStatus('${b.id}', 'confirmed'); this.closest('.modal-overlay').remove();"><i class="fas fa-check"></i> Confirm Booking</button>` : ''}
                        <button class="btn btn-danger" onclick="if(confirm('Delete this booking?')) { deleteBooking('${b.id}'); this.closest('.modal-overlay').remove(); }"><i class="fas fa-trash"></i> Delete</button>
                    </div>
                </div>
            `;
                document.body.appendChild(modal);
            }

            // Global search state for orders
            let orderSearchQuery = '';

            async function loadAdminPrintOrders(searchQuery = '') {
                orderSearchQuery = searchQuery;
                let printOrders = await getCachedData('printOrders');
                const printingLabs = await getCachedData('printingLabs');

                // Filter out orders with empty/invalid IDs
                printOrders = printOrders.filter(o => o.id && o.id.length > 0);

                // Apply search filter if provided
                if (searchQuery && searchQuery.trim()) {
                    const query = searchQuery.toLowerCase().trim();
                    printOrders = printOrders.filter(o => {
                        const orderId = (o.orderId || o.id || '').toLowerCase();
                        const clientName = (o.clientName || '').toLowerCase();
                        const clientEmail = (o.clientEmail || '').toLowerCase();
                        const clientPhone = (o.clientPhone || '').toLowerCase();
                        const labName = (o.labName || '').toLowerCase();
                        return orderId.includes(query) ||
                            clientName.includes(query) ||
                            clientEmail.includes(query) ||
                            clientPhone.includes(query) ||
                            labName.includes(query);
                    });
                }

                document.getElementById('app').innerHTML = `
                <div class="dashboard-container">
                    <aside class="sidebar">
                        <div class="sidebar-logo" style="color: var(--accent-gold);"><i class="fas fa-crown"></i> Admin Panel</div>
                        <ul class="nav-menu">
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminDashboard()"><i class="fas fa-tachometer-alt"></i> Overview</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminApprovals()"><i class="fas fa-user-check"></i> Approvals</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPhotographers()"><i class="fas fa-palette"></i> Designers</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminPrintingLabs()"><i class="fas fa-print"></i> Printing Labs</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadAdminBookings()"><i class="fas fa-calendar-check"></i> Bookings</a></li>
                            <li class="nav-item"><a class="nav-link active"><i class="fas fa-shopping-cart"></i> Orders</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="loadWebsite()"><i class="fas fa-home"></i> Back to Home</a></li>
                            <li class="nav-item"><a class="nav-link" onclick="logout()"><i class="fas fa-sign-out-alt"></i> Logout</a></li>
                        </ul>
                    </aside>
                    <main class="main-content">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 25px; flex-wrap: wrap; gap: 15px;">
                            <h1 class="page-title" style="margin: 0;">Print Orders</h1>
                            <div style="display: flex; gap: 10px; align-items: center;">
                                <div style="position: relative;">
                                    <input type="text" id="orderSearchInput" placeholder="Search by ID, Name, Phone..." 
                                        value="${searchQuery}" 
                                        onkeyup="if(event.key==='Enter') searchOrders()"
                                        style="padding: 10px 15px 10px 40px; border-radius: 25px; border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.05); color: white; width: 280px; font-size: 13px;">
                                    <i class="fas fa-search" style="position: absolute; left: 15px; top: 50%; transform: translateY(-50%); color: rgba(255,255,255,0.4);"></i>
                                </div>
                                <button class="btn btn-primary btn-sm" onclick="searchOrders()" style="border-radius: 25px;">
                                    <i class="fas fa-search"></i> Search
                                </button>
                                ${searchQuery ? `<button class="btn btn-secondary btn-sm" onclick="loadAdminPrintOrders('')" style="border-radius: 25px;">
                                    <i class="fas fa-times"></i> Clear
                                </button>` : ''}
                            </div>
                        </div>
                        
                        ${searchQuery ? `<div style="margin-bottom: 15px; padding: 10px 15px; background: rgba(52,152,219,0.1); border-radius: 10px; color: var(--blue); font-size: 13px;">
                            <i class="fas fa-filter"></i> Showing results for: <strong>"${searchQuery}"</strong> (${printOrders.length} found)
                        </div>` : ''}
                        
                        <div class="admin-table-container">
                            <table class="admin-table">
                                <thead>
                                    <tr><th>Order ID</th><th>Printing Lab Details</th><th>Customer Details</th><th>Payment</th><th>Status</th><th>Amount</th><th>Actions</th></tr>
                                </thead>
                                <tbody>
                                    ${printOrders.map(o => {
                    const lab = printingLabs.find(l => l.id === o.labId);
                    const uniqueOrderId = o.orderId || o.id;
                    return `
                                            <tr>
                                                <td>
                                                    <div style="display: flex; flex-direction: column; gap: 4px;">
                                                        <div style="display: flex; align-items: center; gap: 6px;">
                                                            <code style="color: var(--blue); font-size: 12px; font-weight: 700; background: rgba(52,152,219,0.1); padding: 4px 8px; border-radius: 6px;">${uniqueOrderId.toUpperCase()}</code>
                                                            <button onclick="copyToClipboard('${uniqueOrderId.toUpperCase()}')" style="background: none; border: none; color: rgba(255,255,255,0.5); cursor: pointer; padding: 2px;" title="Copy Order ID"><i class="far fa-copy"></i></button>
                                                        </div>
                                                        <small style="color: rgba(255,255,255,0.4); font-size: 10px;"><i class="fas fa-clock" style="margin-right: 3px;"></i>${o.deadline || 'N/A'}</small>
                                                    </div>
                                                </td>
                                                <td>
                                                    <div style="display: flex; align-items: center; gap: 10px;">
                                                        <div style="width: 40px; height: 40px; border-radius: 50%; overflow: hidden; background: linear-gradient(135deg, var(--blue), #2980b9); flex-shrink: 0;">
                                                            ${lab?.profilePhoto ? `<img src="${lab.profilePhoto}" style="width: 100%; height: 100%; object-fit: cover;">` : `<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-weight: 700;">${(lab?.name || 'L').charAt(0)}</div>`}
                                                        </div>
                                                        <div>
                                                            <div style="font-weight: 600;">${lab?.name || o.labName || 'Unknown'}</div>
                                                            <div style="font-size: 11px; color: rgba(255,255,255,0.5);">${lab?.specialty || 'Printing Lab'}</div>
                                                            <div style="font-size: 10px; color: rgba(255,255,255,0.4);">${lab?.email || o.labEmail || ''}</div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td>
                                                    <div style="line-height: 1.5;">
                                                        <div style="font-weight: 600; color: white;">${o.clientName || 'N/A'}</div>
                                                        <div style="font-size: 11px; color: rgba(255,255,255,0.6);"><i class="fas fa-envelope" style="width: 14px; margin-right: 3px;"></i>${o.clientEmail || 'N/A'}</div>
                                                        <div style="font-size: 11px; color: rgba(255,255,255,0.6);"><i class="fas fa-phone" style="width: 14px; margin-right: 3px;"></i>${o.clientPhone || 'N/A'}</div>
                                                        ${o.message ? `<div style="font-size: 10px; color: var(--blue); margin-top: 4px; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${o.message}"><i class="fas fa-map-marker-alt" style="margin-right: 3px;"></i>${o.message}</div>` : ''}
                                                    </div>
                                                </td>
                                                <td>
                                                    <div style="font-size: 13px; font-weight: 600; color: var(--green); margin-bottom: 4px;">${o.paymentStats || 'Pending'}</div>
                                                    ${o.paymentProof ? `<button class="btn btn-secondary btn-sm" style="padding: 2px 8px; font-size: 10px;" onclick="viewPaymentProof('${o.paymentProof}')"><i class="fas fa-image"></i> View Proof</button>` : '<span style="color: rgba(255,255,255,0.3); font-size: 11px;">No Proof</span>'}
                                                </td>
                                                <td><span class="status-badge ${o.status === 'completed' ? 'status-active' : o.status === 'pending' ? 'status-pending' : 'status-suspended'}">${o.status || 'Pending'}</span></td>
                                                <td style="color: var(--green); font-weight: 600;">₹${(o.price || 0).toLocaleString()}</td>
                                                <td>
                                                    <div class="action-btns" style="display: flex; gap: 5px; flex-wrap: wrap;">
                                                        <button class="btn btn-secondary btn-sm" onclick="viewOrderDetails('${o.id}')" title="View Details"><i class="fas fa-eye"></i></button>
                                                        ${o.status !== 'completed' ? `<button class="btn btn-success btn-sm" onclick="updateOrderStatus('${o.id}', 'completed')" title="Complete Order"><i class="fas fa-check"></i></button>` : ''}
                                                        <button class="btn btn-danger btn-sm" onclick="deleteOrder('${o.id}')" title="Delete"><i class="fas fa-trash"></i></button>
                                                    </div>
                                                </td>
                                            </tr>
                                        `;
                }).join('') || '<tr><td colspan="7" style="text-align: center; padding: 40px; color: rgba(255,255,255,0.5);">No print orders found</td></tr>'}
                                </tbody>
                            </table>
                        </div>
                    </main>
                </div>
            `;
            }

            function searchOrders() {
                const query = document.getElementById('orderSearchInput').value;
                loadAdminPrintOrders(query);
            }

            // Copy to clipboard utility function
            function copyToClipboard(text) {
                navigator.clipboard.writeText(text).then(() => {
                    showToast('Copied: ' + text, 'success');
                }).catch(() => {
                    showToast('Failed to copy', 'error');
                });
            }

            async function viewOrderDetails(orderId) {
                const printOrders = await getCachedData('printOrders');
                const printingLabs = await getCachedData('printingLabs');
                const o = printOrders.find(x => x.id === orderId);
                if (!o) { showToast('Order not found', 'error'); return; }

                const lab = printingLabs.find(l => l.id === o.labId);
                const uniqueOrderId = o.orderId || o.id;

                const modal = document.createElement('div');
                modal.className = 'modal-overlay';
                modal.style.display = 'flex';
                modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
                modal.innerHTML = `
                <div style="background: #111; border-radius: 20px; max-width: 600px; width: 95%; max-height: 90vh; overflow-y: auto; border: 1px solid var(--light-gray); position: relative; padding: 30px;">
                    <button onclick="this.parentElement.parentElement.remove()" style="position: absolute; top: 15px; right: 15px; width: 36px; height: 36px; background: rgba(255,255,255,0.1); border: none; color: white; border-radius: 50%; cursor: pointer;"><i class="fas fa-times"></i></button>
                    
                    <div style="text-align: center; margin-bottom: 25px;">
                        <div style="background: linear-gradient(135deg, rgba(52,152,219,0.1), rgba(41,128,185,0.05)); padding: 12px 20px; border-radius: 25px; display: inline-block; border: 1px solid rgba(52,152,219,0.3);">
                            <span style="font-size: 11px; color: rgba(255,255,255,0.5);">ORDER ID</span><br>
                            <div style="display: flex; align-items: center; gap: 10px; justify-content: center;">
                                <span style="font-size: 18px; font-weight: 700; color: var(--blue);">${uniqueOrderId.toUpperCase()}</span>
                                <button onclick="copyToClipboard('${uniqueOrderId.toUpperCase()}')" style="background: rgba(52,152,219,0.2); border: none; color: var(--blue); cursor: pointer; padding: 5px 10px; border-radius: 6px; font-size: 12px;"><i class="far fa-copy"></i> Copy</button>
                            </div>
                        </div>
                    </div>
                    
                    <h2 style="text-align: center; margin-bottom: 5px;">Order Details</h2>
                    <p style="text-align: center; color: rgba(255,255,255,0.5); font-size: 13px; margin-bottom: 25px;">Created: ${o.createdAt?.toDate ? o.createdAt.toDate().toLocaleString() : 'N/A'}</p>
                    
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 25px;">
                        <!-- Printing Lab Section -->
                        <div style="background: rgba(52,152,219,0.05); border: 1px solid rgba(52,152,219,0.2); border-radius: 16px; padding: 20px;">
                            <h4 style="color: var(--blue); margin-bottom: 15px; font-size: 13px; text-transform: uppercase; letter-spacing: 1px;"><i class="fas fa-print" style="margin-right: 6px;"></i>Printing Lab</h4>
                            <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 12px;">
                                <div style="width: 50px; height: 50px; border-radius: 50%; overflow: hidden; background: linear-gradient(135deg, var(--blue), #2980b9); border: 2px solid var(--blue);">
                                    ${lab?.profilePhoto ? `<img src="${lab.profilePhoto}" style="width: 100%; height: 100%; object-fit: cover;">` : `<div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 20px;">${(lab?.name || 'L').charAt(0)}</div>`}
                                </div>
                                <div>
                                    <div style="font-weight: 600; font-size: 15px;">${lab?.name || o.labName || 'Unknown'}</div>
                                    <div style="font-size: 12px; color: var(--blue);">${lab?.specialty || 'Printing Lab'}</div>
                                </div>
                            </div>
                            <div style="font-size: 12px; line-height: 1.8; color: rgba(255,255,255,0.6);">
                                <div><i class="fas fa-envelope" style="width: 16px;"></i> ${lab?.email || o.labEmail || 'N/A'}</div>
                                <div><i class="fas fa-phone" style="width: 16px;"></i> ${lab?.phone || 'N/A'}</div>
                                <div><i class="fas fa-map-marker-alt" style="width: 16px;"></i> ${lab?.location || 'N/A'}</div>
                            </div>
                        </div>
                        
                        <!-- Customer Section -->
                        <div style="background: rgba(0,210,106,0.05); border: 1px solid rgba(0,210,106,0.2); border-radius: 16px; padding: 20px;">
                            <h4 style="color: var(--green); margin-bottom: 15px; font-size: 13px; text-transform: uppercase; letter-spacing: 1px;"><i class="fas fa-user" style="margin-right: 6px;"></i>Customer</h4>
                            <div style="font-weight: 600; font-size: 15px; margin-bottom: 12px;">${o.clientName || 'N/A'}</div>
                            <div style="font-size: 12px; line-height: 1.8; color: rgba(255,255,255,0.6);">
                                <div><i class="fas fa-envelope" style="width: 16px;"></i> ${o.clientEmail || 'N/A'}</div>
                                <div><i class="fas fa-phone" style="width: 16px;"></i> ${o.clientPhone || 'N/A'}</div>
                                <div><i class="fas fa-calendar" style="width: 16px;"></i> ${o.deadline || 'N/A'}</div>
                            </div>
                        </div>
                    </div>
                    
                    ${o.message ? `<div style="background: rgba(255,255,255,0.03); border-radius: 12px; padding: 15px; margin-bottom: 20px;">
                        <h4 style="font-size: 13px; color: rgba(255,255,255,0.5); margin-bottom: 8px;"><i class="fas fa-map-marker-alt" style="margin-right: 6px;"></i>Delivery Address</h4>
                        <p style="color: white; font-size: 14px; margin: 0;">${o.message}</p>
                    </div>` : ''}
                    
                    <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 15px; margin-bottom: 20px;">
                        <div style="background: rgba(0,210,106,0.1); border-radius: 12px; padding: 15px; text-align: center;">
                            <div style="font-size: 22px; font-weight: 700; color: var(--green);">₹${(o.price || 0).toLocaleString()}</div>
                            <div style="font-size: 11px; color: rgba(255,255,255,0.5);">Total Amount</div>
                        </div>
                        <div style="background: rgba(255,193,7,0.1); border-radius: 12px; padding: 15px; text-align: center;">
                            <div style="font-size: 16px; font-weight: 600; color: #ffc107;">${o.paymentStats || 'Pending'}</div>
                            <div style="font-size: 11px; color: rgba(255,255,255,0.5);">Payment Status</div>
                        </div>
                        <div style="background: ${o.status === 'completed' ? 'rgba(0,210,106,0.1)' : 'rgba(255,193,7,0.1)'}; border-radius: 12px; padding: 15px; text-align: center;">
                            <div style="font-size: 16px; font-weight: 600; color: ${o.status === 'completed' ? 'var(--green)' : '#ffc107'};">${(o.status || 'Pending').toUpperCase()}</div>
                            <div style="font-size: 11px; color: rgba(255,255,255,0.5);">Order Status</div>
                        </div>
                    </div>
                    
                    ${o.paymentProof ? `<div style="margin-bottom: 20px;">
                        <h4 style="font-size: 13px; color: rgba(255,255,255,0.5); margin-bottom: 10px;"><i class="fas fa-receipt" style="margin-right: 6px;"></i>Payment Proof</h4>
                        <img src="${o.paymentProof}" style="width: 100%; max-height: 200px; object-fit: contain; border-radius: 12px; border: 1px solid rgba(255,255,255,0.1);">
                    </div>` : ''}
                    
                    <div style="display: flex; gap: 10px; justify-content: center;">
                        ${o.status !== 'completed' ? `<button class="btn btn-success" onclick="updateOrderStatus('${o.id}', 'completed'); this.closest('.modal-overlay').remove();"><i class="fas fa-check"></i> Complete Order</button>` : ''}
                        <button class="btn btn-danger" onclick="if(confirm('Delete this order?')) { deleteOrder('${o.id}'); this.closest('.modal-overlay').remove(); }"><i class="fas fa-trash"></i> Delete</button>
                    </div>
                </div>
            `;
                document.body.appendChild(modal);
            }

            async function updateBookingStatus(id, status) {
                try {
                    await db.collection('bookings').doc(id).update({ status });
                    showToast(`Booking ${status}!`, 'success');
                    loadAdminBookings();
                } catch (e) { showToast(e.message, 'error'); }
            }

            async function deleteBooking(id) {
                // Check for empty or invalid ID
                if (!id || id.trim() === '') {
                    showToast('Cannot delete: Invalid booking ID. Removing from cache...', 'info');
                    cache.bookings = cache.bookings.filter(b => b.id && b.id.trim() !== '');
                    loadAdminBookings(bookingSearchQuery);
                    return;
                }

                if (!confirm('Are you sure you want to delete this booking?')) return;
                try {
                    await db.collection('bookings').doc(id).delete();
                    cache.bookings = cache.bookings.filter(b => b.id !== id);
                    showToast('Booking deleted successfully', 'success');
                    loadAdminBookings(bookingSearchQuery);
                } catch (e) {
                    console.error('Delete booking error:', e);
                    showToast('Error deleting booking: ' + e.message, 'error');
                }
            }

            async function updateOrderStatus(id, status) {
                try {
                    await db.collection('printOrders').doc(id).update({ status });
                    showToast(`Order ${status}!`, 'success');
                    loadAdminPrintOrders();
                } catch (e) { showToast(e.message, 'error'); }
            }

            async function deleteOrder(id) {
                if (!confirm('Are you sure you want to delete this order?')) return;
                try {
                    await db.collection('printOrders').doc(id).delete();
                    showToast('Order deleted', 'success');
                    loadAdminPrintOrders();
                } catch (e) { showToast(e.message, 'error'); }
            }

            // ==================== VIEW PROFILES ====================


            // ==================== ANIMATIONS ====================
            function initScrollAnimations() {
                const observer = new IntersectionObserver((entries) => {
                    entries.forEach(entry => {
                        if (entry.isIntersecting) entry.target.classList.add('visible');
                    });
                }, { threshold: 0.1 });
                document.querySelectorAll('.scroll-reveal').forEach(el => observer.observe(el));
            }
        }
    