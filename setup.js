require('dotenv').config();
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');

async function setupDatabase() {
    const dbConfig = {
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || ''
    };

    let connection;

    try {
        // Connect to MySQL server (without specifying database)
        connection = await mysql.createConnection(dbConfig);
        console.log('Connected to MySQL server.');

        const dbName = process.env.DB_NAME || 'jlsecurity';

        // Create Database
        await connection.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\``);
        console.log(`Database "${dbName}" checked/created.`);

        // Switch to the database
        await connection.query(`USE \`${dbName}\``);

        // Create Users Table
        await connection.query(`
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                email VARCHAR(255) NOT NULL UNIQUE,
                password VARCHAR(255) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('Table "users" checked/created.');

        // Check/Add Reset Token Columns
        const [columns] = await connection.query("SHOW COLUMNS FROM users LIKE 'reset_token'");
        if (columns.length === 0) {
            await connection.query("ALTER TABLE users ADD COLUMN reset_token VARCHAR(255) NULL, ADD COLUMN reset_token_expires BIGINT NULL");
            console.log('Added reset_token columns to users table.');
        }

        // Create Services Table
        await connection.query(`
            CREATE TABLE IF NOT EXISTS services (
                id INT AUTO_INCREMENT PRIMARY KEY,
                title VARCHAR(255) NOT NULL,
                description TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('Table "services" checked/created.');

        // Seed Services if empty
        const [existingServices] = await connection.query('SELECT id FROM services LIMIT 1');
        if (existingServices.length === 0) {
            const initialServices = [
                {
                    title: 'Mobile Patrols',
                    description: 'Visible, randomized patrol services to deter criminal activity and ensure the safety of your premises.'
                },
                {
                    title: 'Alarm Response',
                    description: '24/7 rapid response to alarm activations. We attend, verify, and secure your property immediately.'
                },
                {
                    title: 'Static Guards',
                    description: 'Professional on-site security officers for retail, construction sites, events, and gatehouse duties.'
                },
                {
                    title: 'Cash in Transit',
                    description: 'Secure, covert or overt transport of cash and valuables to and from banking facilities.'
                }
            ];

            for (const service of initialServices) {
                await connection.query('INSERT INTO services (title, description) VALUES (?, ?)', [service.title, service.description]);
            }
            console.log('Seeded initial services.');
        }

        // Create Page Content Table
        await connection.query(`
            CREATE TABLE IF NOT EXISTS page_content (
                id INT AUTO_INCREMENT PRIMARY KEY,
                page_name VARCHAR(50) NOT NULL,
                section_key VARCHAR(50) NOT NULL,
                content_type VARCHAR(20) DEFAULT 'text',
                content_value TEXT,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY unique_section (page_name, section_key)
            )
        `);
        console.log('Table "page_content" checked/created.');

        // Seed Page Content
        const pageContentData = [
            // Home (index)
            { page: 'index', key: 'hero_heading', type: 'text', value: 'Protecting what matters most – your people, property, and peace of mind.' },
            { page: 'index', key: 'hero_text', type: 'text', value: 'L & J Integrated Security is a trusted local provider offering reliable, fully licensed security services across Leeton and the wider Riverina region. We specialise in mobile patrols, alarm responses, static guards, cash in transit, and staff escort services — combining professionalism with genuine local care.\n\nOur team is available **24 hours a day, 7 days a week**, delivering security solutions that keep your business safe and your mind at ease.' },
            { page: 'index', key: 'hero_image', type: 'image', value: 'IMG_20251226_063959.jpg' },

            // About
            { page: 'about', key: 'intro_title', type: 'text', value: 'Locally Owned. Professionally Run. Community Focused.' },
            { page: 'about', key: 'intro_text', type: 'text', value: 'Established in **2016**, L & J Integrated Security is proudly owned and operated by **Jessica and Luke Parker**, a husband-and-wife partnership based in Leeton, NSW. With years of hands-on experience in patrol operations, static guarding, alarm response, and secure cash logistics, our team brings a blend of professionalism, accountability, and small-town reliability to every job.\n\nWe understand our community because we’re part of it — protecting local businesses, venues, and public spaces with the same dedication we’d give our own.' },
            { page: 'about', key: 'about_image', type: 'image', value: 'IMG_20251226_063959.jpg' },
            { page: 'about', key: 'values', type: 'json', value: JSON.stringify([{ title: 'Integrity', desc: 'Doing what’s right, even when no one’s watching.' }, { title: 'Reliability', desc: 'Always turning up, always following through.' }, { title: 'Community', desc: 'Building safer towns together.' }, { title: 'Safety', desc: 'Protecting people and property, every shift.' }]) },
            { page: 'about', key: 'testimonials', type: 'json', value: JSON.stringify([{ quote: 'Professional and dependable – we trust L & J with our alarm response every night.', author: '– Local Business Owner, Leeton' }, { quote: 'Always on time and always professional. Great team to deal with.', author: '– Venue Manager' }]) },

            // Coverage
            { page: 'coverage', key: 'subtitle', type: 'text', value: 'Proudly Protecting the Riverina' },
            { page: 'coverage', key: 'areas_text', type: 'text', value: 'We service:\n\n* **Leeton & Yanco**\n* **Griffith & Narrandera**\n* Wagga region (**by arrangement**)' },
            { page: 'coverage', key: 'patrol_zones', type: 'text', value: 'Industrial Area | Dunn Avenue | Brady Way | Main Street | Wade Avenue | Leeton Soldiers Club | Local depots & storage facilities' },
            { page: 'coverage', key: 'compliance_intro', type: 'text', value: 'We operate under strict **SLED** and **WHS** compliance to ensure both client and guard safety at all times.' },
            { page: 'coverage', key: 'safety_commitment', type: 'json', value: JSON.stringify(['Regular site-specific risk assessments.', 'Mandatory use of appropriate Personal Protective Equipment (PPE).', 'Strict incident reporting and investigation procedures.', 'Lone worker safety checks and communication protocols.']) },
            { page: 'coverage', key: 'compliance_details', type: 'json', value: JSON.stringify(['**NSW Master Security Licence 000102457**', 'All personnel individually licensed by the NSW Police Force (SLED)', 'ABN 42 534 291 210', 'Public Liability and Workers Compensation insurance maintained']) },

            // Careers
            { page: 'careers', key: 'subtitle', type: 'text', value: 'Join the L & J Team' },
            { page: 'careers', key: 'intro_text', type: 'text', value: 'If you’re reliable, professional, and want to work with a respected local security firm, we’d love to hear from you.' },
            { page: 'careers', key: 'careers_image', type: 'image', value: 'IMG_20251226_063959.jpg' },
            { page: 'careers', key: 'looking_for', type: 'json', value: JSON.stringify(['Licensed Security Guards (Class 1A or above)', 'Patrol Officers', 'Alarm Responders']) },
            { page: 'careers', key: 'requirements', type: 'json', value: JSON.stringify(['Current NSW Security Licence', 'Current First Aid Certificate', 'Driver’s Licence', 'Availability for nights and weekends']) },
            { page: 'careers', key: 'cta_email', type: 'text', value: 'ljservices@outlook.com.au' },

            // FAQ
            { page: 'faq', key: 'questions', type: 'json', value: JSON.stringify([{ q: 'Are your guards licensed?', a: 'Yes, all guards are fully licensed and trained through SLED-approved courses.' }, { q: 'Do you operate 24/7?', a: 'Yes – we’re available day and night for patrols, alarm response, and emergency callouts.' }, { q: 'Do you service outside Leeton?', a: 'We regularly operate in Griffith, Narrandera, and surrounding areas.' }]) },

            // Services (Additional)
            { page: 'services', key: 'additional_services', type: 'json', value: JSON.stringify(['Property lock-up / unlock', 'Site welfare checks', 'CCTV monitoring', 'Static night watch']) },

            // Settings
            { page: 'settings', key: 'analytics_id', type: 'text', value: 'G-XXXXXXXXXX' }
        ];

        for (const item of pageContentData) {
            await connection.query(`
                INSERT INTO page_content (page_name, section_key, content_type, content_value)
                VALUES (?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE content_value = VALUES(content_value), content_type = VALUES(content_type)
            `, [item.page, item.key, item.type, item.value]);
        }
        console.log('Seeded page content.');

        // Seed Admin User
        const adminEmail = 'ljservices@outlook.com.au';
        const adminPassword = 'password'; // Temporary password

        // Check if admin exists
        const [rows] = await connection.query('SELECT * FROM users WHERE email = ?', [adminEmail]);

        if (rows.length === 0) {
            const hashedPassword = await bcrypt.hash(adminPassword, 10);
            await connection.query('INSERT INTO users (email, password) VALUES (?, ?)', [adminEmail, hashedPassword]);
            console.log(`Admin user "${adminEmail}" created with temporary password.`);
        } else {
            console.log(`Admin user "${adminEmail}" already exists. Skipping creation.`);
        }

    } catch (error) {
        console.error('Database setup failed:', error);
    } finally {
        if (connection) await connection.end();
    }
}

setupDatabase();