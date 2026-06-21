document.addEventListener('DOMContentLoaded', function() {
    const navList = document.getElementById('nav-list');
    const menuToggle = document.querySelector('.menu-toggle');
    const menuOverlay = document.getElementById('menu-overlay');

    // --- Mobile Menu Toggle ---
    function closeMenu() {
        navList.setAttribute('data-visible', 'false');
        menuToggle.setAttribute('aria-expanded', 'false');
        menuOverlay.classList.remove('is-visible');
    }

    function openMenu() {
        navList.setAttribute('data-visible', 'true');
        menuToggle.setAttribute('aria-expanded', 'true');
        menuOverlay.classList.add('is-visible');
    }

    if (menuToggle && navList && menuOverlay) {
        menuToggle.addEventListener('click', () => {
            const isVisible = navList.getAttribute('data-visible') === 'true';
            isVisible ? closeMenu() : openMenu();
        });

        // Close menu when overlay is clicked
        menuOverlay.addEventListener('click', closeMenu);
    }

    // --- Shrink Header on Scroll ---
    const header = document.getElementById('top-header');
    if (header) {
        window.addEventListener('scroll', function() {
            if (window.scrollY > 50) { // Add class after scrolling 50px
                header.classList.add('header-scrolled');
            } else {
                header.classList.remove('header-scrolled');
            }
        });
    }

    // --- Active Navigation Link Highlighting ---
    const currentPage = window.location.pathname.split('/').pop();
    const navLinks = document.querySelectorAll('.nav-list-item a');

    navLinks.forEach(link => {
        const linkPage = link.getAttribute('href');
        // Strip .html extension for comparison
        const linkPageClean = linkPage ? linkPage.replace(/\.html$/, '') : '';
        // Handle the case for the homepage (index.html or empty path)
        if (linkPageClean === currentPage || (currentPage === '' && linkPageClean === 'index')) {
            link.classList.add('active-link');
        }
    });

    // --- Animate Section Titles on Scroll ---
    const titleObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('is-visible');
                observer.unobserve(entry.target); // Stop observing after animation
            }
        });
    }, {
        rootMargin: '0px',
        threshold: 0.1 // Trigger when 10% of the title is visible
    });

    const titlesToAnimate = document.querySelectorAll('.section-title');
    titlesToAnimate.forEach(title => titleObserver.observe(title));


    // --- Basic FAQ Toggle (Optional) ---
    const faqTerms = document.querySelectorAll('.faq-list dt');
    faqTerms.forEach(dt => {
        dt.addEventListener('click', () => {
            // Toggle an 'active' class on the clicked question
            dt.classList.toggle('active');

            const dd = dt.nextElementSibling;
            // If the question is now active, expand the answer
            if (dt.classList.contains('active')) {
                dd.style.padding = '10px 15px'; // Restore padding
                // Use requestAnimationFrame to ensure padding is applied before measuring scrollHeight
                requestAnimationFrame(() => {
                    dd.style.maxHeight = dd.scrollHeight + 'px';
                });
            } else {
                // Otherwise, collapse it
                dd.style.maxHeight = null;
                dd.style.padding = '0 15px';
            }
        });
    });

    // --- Cookie Consent Banner ---
    const cookieConsent = localStorage.getItem('cookieConsent');
    
    // Only show if the user hasn't accepted yet
    if (!cookieConsent) {
        showCookieBanner();
    }

    function showCookieBanner() {
        const banner = document.createElement('div');
        banner.id = 'cookie-banner';
        banner.innerHTML = `
            <p>We use cookies purely for site analytics. By using our site, you agree to our use of cookies.</p>
            <button id="accept-cookies" class="btn-accept">Accept</button>
        `;
        document.body.appendChild(banner);

        // Small delay to allow DOM render before adding class for transition
        setTimeout(() => {
            banner.classList.add('visible');
        }, 100);

        document.getElementById('accept-cookies').addEventListener('click', () => {
            // Save preference so it doesn't show again
            localStorage.setItem('cookieConsent', 'true');
            
            // Hide banner
            banner.classList.remove('visible');
            
            // Remove from DOM after animation finishes
            setTimeout(() => {
                banner.remove();
            }, 300); 
        });
    }

    // --- Dynamic Content Loading ---
    const pageName = currentPage === '' || currentPage === 'index' ? 'index' : currentPage;
    
    // Load Global Settings (Analytics)
    fetch('/api/content?page=settings')
        .then(res => res.json())
        .then(data => {
            const analyticsItem = data.find(item => item.section_key === 'analytics_id');
            if (analyticsItem && analyticsItem.content_value && analyticsItem.content_value !== 'G-XXXXXXXXXX') {
                loadGoogleAnalytics(analyticsItem.content_value);
            }
        })
        .catch(err => console.error('Error loading settings:', err));

    function loadGoogleAnalytics(id) {
        const script1 = document.createElement('script');
        script1.async = true;
        script1.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
        document.head.appendChild(script1);

        const script2 = document.createElement('script');
        script2.innerHTML = `
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${id}');
        `;
        document.head.appendChild(script2);
    }

    // Only fetch if there are elements waiting for content
    if (document.querySelector('[data-content-key]')) {
        fetch(`/api/content?page=${pageName}`)
            .then(res => res.json())
            .then(data => {
                data.forEach(item => {
                    const element = document.querySelector(`[data-content-key="${item.section_key}"]`);
                    if (element) {
                        renderContent(element, item.content_type, item.content_value);
                    }
                });
            })
            .catch(err => console.error('Error loading content:', err));
    }

    function renderContent(element, type, value) {
        if (type === 'text') {
            // Simple markdown-like parser for **bold** and newlines
            let html = value
                .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
                .replace(/\n/g, '<br>');
            
            // Handle lists in text (lines starting with *)
            if (html.includes('* ')) {
                html = html.replace(/^\* (.*$)/gm, '<li>$1</li>');
                // Wrap li's in ul if they aren't already (simple heuristic)
                if (html.includes('<li>') && !html.includes('<ul>')) {
                    html = html.replace(/((<li>.*<\/li>\s*)+)/g, '<ul>$1</ul>');
                }
            }
            element.innerHTML = html;
        } else if (type === 'image') {
            element.src = value;
        } else if (type === 'json') {
            try {
                const data = JSON.parse(value);
                const key = element.getAttribute('data-content-key');
                
                // Specific renderers for complex JSON structures
                if (key === 'values') {
                    let html = '<h4>Our Values:</h4><ul>';
                    data.forEach(v => {
                        html += `<li><strong>${v.title}</strong>: ${v.desc}</li>`;
                    });
                    html += '</ul>';
                    element.innerHTML = html;
                } else if (key === 'testimonials') {
                    let html = '';
                    data.forEach(t => {
                        html += `
                            <div class="testimonial-card">
                                <p>“${t.quote}”</p>
                                <footer>${t.author}</footer>
                            </div>`;
                    });
                    element.innerHTML = html;
                } else if (key === 'safety_commitment' || key === 'compliance_details' || key === 'looking_for' || key === 'requirements' || key === 'additional_services') {
                    let html = '';
                    data.forEach(item => {
                        // Handle bolding in list items
                        const text = item.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
                        html += `<li>${text}</li>`;
                    });
                    element.innerHTML = html;
                } else if (key === 'questions') {
                    let html = '';
                    data.forEach(qa => {
                        html += `<dt>${qa.q}</dt><dd>${qa.a}</dd>`;
                    });
                    element.innerHTML = html;
                    // Re-attach listeners for FAQ toggle since we just added new DOM elements
                    attachFaqListeners();
                }
            } catch (e) {
                console.error('Error parsing JSON content', e);
            }
        }
    }

    function attachFaqListeners() {
        const faqTerms = document.querySelectorAll('.faq-list dt');
        faqTerms.forEach(dt => {
            // Remove old listeners to avoid duplicates if called multiple times
            const newDt = dt.cloneNode(true);
            dt.parentNode.replaceChild(newDt, dt);
            
            newDt.addEventListener('click', () => {
                newDt.classList.toggle('active');
                const dd = newDt.nextElementSibling;
                if (newDt.classList.contains('active')) {
                    dd.style.padding = '10px 15px';
                    requestAnimationFrame(() => {
                        dd.style.maxHeight = dd.scrollHeight + 'px';
                    });
                } else {
                    dd.style.maxHeight = null;
                    dd.style.padding = '0 15px';
                }
            });
        });
    }
});