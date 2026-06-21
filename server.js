require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const db = require('./db');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const formidable = require('formidable');

const PORT = 8080;
const sessions = new Map(); // In-memory session store

// Ensure temp directory exists for uploads
const tempDir = path.join(__dirname, 'temp');
if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir);
}

// Automatic cleanup of temp files older than 1 hour
setInterval(() => {
    fs.readdir(tempDir, (err, files) => {
        if (err) return console.error('Temp cleanup error:', err);
        
        const now = Date.now();
        files.forEach(file => {
            const filePath = path.join(tempDir, file);
            fs.stat(filePath, (err, stats) => {
                if (err) return;
                if (now - stats.mtimeMs > 3600000) { // 1 hour
                    fs.unlink(filePath, err => {
                        if (err) console.error(`Failed to delete temp file ${file}:`, err);
                    });
                }
            });
        });
    });
}, 3600000); // Run every hour

const mimeTypes = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.xml': 'application/xml',
    '.txt': 'text/plain',
};

const server = http.createServer(async (req, res) => {
    console.log(`Request: ${req.method} ${req.url}`);

    // Parse URL to handle query strings correctly
    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    const pathname = decodeURIComponent(parsedUrl.pathname);

    // --- API: GET SERVICES (Public) ---
    if (req.method === 'GET' && pathname === '/api/services') {
        try {
            const [rows] = await db.query('SELECT * FROM services ORDER BY created_at ASC');
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(rows));
        } catch (err) {
            console.error(err);
            res.writeHead(500);
            res.end(JSON.stringify({ error: 'Database error' }));
        }
        return;
    }

    // --- API: GET PAGE CONTENT ---
    if (req.method === 'GET' && pathname === '/api/content') {
        const page = parsedUrl.searchParams.get('page');
        
        try {
            let query = 'SELECT page_name, section_key, content_type, content_value FROM page_content';
            let params = [];

            if (page) {
                query += ' WHERE page_name = ?';
                params.push(page);
            }

            const [rows] = await db.query(query, params);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(rows));
        } catch (err) {
            console.error(err);
            res.writeHead(500);
            res.end(JSON.stringify({ error: 'Database error' }));
        }
        return;
    }

    // Handle form submissions (POST)
    if (req.method === 'POST') {
        // --- HANDLE MULTIPART/FORM-DATA (File Uploads) ---
        if (req.headers['content-type'] && req.headers['content-type'].includes('multipart/form-data')) {
            const form = new formidable.IncomingForm();
            form.uploadDir = tempDir; // Upload to temp directory
            form.keepExtensions = true;

            form.parse(req, async (err, fields, files) => {
                if (err) {
                    console.error('Error parsing form:', err);
                    res.writeHead(500);
                    res.end('Error parsing form');
                    return;
                }

                // Helper to get field value (formidable v3 returns arrays)
                const getField = (key) => Array.isArray(fields[key]) ? fields[key][0] : fields[key];
                const getFile = (key) => Array.isArray(files[key]) ? files[key][0] : files[key];

                const pathname = decodeURIComponent(parsedUrl.pathname);

                // --- API: UPDATE PAGE CONTENT WITH FILE ---
                if (pathname === '/api/content/update') {
                    const cookies = parseCookies(req);
                    const session = sessions.get(cookies.session_id);
                    if (!session || Date.now() > session.expires) {
                        res.writeHead(401);
                        res.end('Unauthorized');
                        return;
                    }

                    const pageName = getField('page_name');
                    const sectionKey = getField('section_key');
                    let contentValue = getField('content_value');
                    const uploadedFile = getFile('content_file');

                    // If a file was uploaded, rename it to original name and use that as value
                    if (uploadedFile && uploadedFile.originalFilename) {
                        let filename = uploadedFile.originalFilename;
                        let newPath = path.join(__dirname, filename);

                        // Ensure filename is unique to prevent overwriting
                        let counter = 1;
                        while (fs.existsSync(newPath)) {
                            const ext = path.extname(uploadedFile.originalFilename);
                            const name = path.basename(uploadedFile.originalFilename, ext);
                            filename = `${name}_${counter}${ext}`;
                            newPath = path.join(__dirname, filename);
                            counter++;
                        }

                        // Use copy and unlink to handle cross-partition moves safely
                        fs.copyFileSync(uploadedFile.filepath, newPath);
                        fs.unlinkSync(uploadedFile.filepath);
                        
                        contentValue = filename;
                    }

                    await db.query('UPDATE page_content SET content_value = ? WHERE page_name = ? AND section_key = ?', [contentValue, pageName, sectionKey]);
                    res.writeHead(302, { 'Location': '/dashboard' });
                    res.end();
                }
            });
            return;
        }

        let body = '';
        req.on('data', chunk => {
            body += chunk.toString();
        });
        req.on('end', async () => {
            console.log('Form Data Received:', body);

            // Parse the form data
            const formData = new URLSearchParams(body);

            // --- LOGIN LOGIC ---
            if (pathname === '/login') {
                const email = formData.get('email');
                const password = formData.get('password');
                const remember = formData.get('remember');

                try {
                    const [rows] = await db.query('SELECT * FROM users WHERE email = ?', [email]);
                    
                    // Check if user exists and password matches
                    if (rows.length > 0 && await bcrypt.compare(password, rows[0].password)) {
                        console.log(`User ${email} logged in successfully.`);
                        
                        // Create session
                        const sessionId = crypto.randomUUID();
                        
                        // Set expiration: 30 days if "Remember Me" is checked, otherwise 1 hour
                        const maxAge = remember ? 30 * 24 * 60 * 60 : 3600; // seconds
                        const expires = Date.now() + (maxAge * 1000); // milliseconds

                        sessions.set(sessionId, { email, expires });

                        res.writeHead(302, { 'Location': '/dashboard', 'Set-Cookie': `session_id=${sessionId}; HttpOnly; Path=/; Max-Age=${maxAge}` });
                        res.end();
                    } else {
                        console.log(`Failed login attempt for ${email}`);
                        res.writeHead(302, { 'Location': '/login?error=1' });
                        res.end();
                    }
                } catch (err) {
                    console.error('Database error:', err);
                    res.writeHead(500);
                    res.end('Internal Server Error');
                }
                return;
            }

            // --- API: ADD SERVICE (Protected) ---
            if (pathname === '/api/services') {
                const cookies = parseCookies(req);
                const session = sessions.get(cookies.session_id);
                if (!session || Date.now() > session.expires) {
                    res.writeHead(401);
                    res.end('Unauthorized');
                    return;
                }

                const title = formData.get('title');
                const description = formData.get('description');
                
                try {
                    await db.query('INSERT INTO services (title, description) VALUES (?, ?)', [title, description]);
                    res.writeHead(302, { 'Location': '/dashboard' });
                    res.end();
                } catch (err) {
                    console.error('Error adding service:', err);
                    res.writeHead(500);
                    res.end('Error adding service');
                }
                return;
            }

            // --- API: UPDATE SERVICE (Protected) ---
            if (pathname === '/api/services/update') {
                const cookies = parseCookies(req);
                const session = sessions.get(cookies.session_id);
                if (!session || Date.now() > session.expires) {
                    res.writeHead(401);
                    res.end('Unauthorized');
                    return;
                }

                const id = formData.get('id');
                const title = formData.get('title');
                const description = formData.get('description');
                
                try {
                    await db.query('UPDATE services SET title = ?, description = ? WHERE id = ?', [title, description, id]);
                    res.writeHead(302, { 'Location': '/dashboard' });
                    res.end();
                } catch (err) {
                    console.error('Error updating service:', err);
                    res.writeHead(500);
                    res.end('Error updating service');
                }
                return;
            }

            // --- API: DELETE SERVICE (Protected) ---
            if (pathname === '/api/services/delete') {
                const cookies = parseCookies(req);
                const session = sessions.get(cookies.session_id);
                if (!session || Date.now() > session.expires) {
                    res.writeHead(401);
                    res.end('Unauthorized');
                    return;
                }

                const id = formData.get('id');
                try {
                    await db.query('DELETE FROM services WHERE id = ?', [id]);
                    res.writeHead(302, { 'Location': '/dashboard' });
                    res.end();
                } catch (err) {
                    console.error('Error deleting service:', err);
                    res.writeHead(500);
                    res.end('Error deleting service');
                }
                return;
            }

            // --- FORGOT PASSWORD LOGIC ---
            if (pathname === '/forgot-password') {
                const email = formData.get('email');
                
                try {
                    const [rows] = await db.query('SELECT * FROM users WHERE email = ?', [email]);
                    if (rows.length > 0) {
                        const token = crypto.randomBytes(32).toString('hex');
                        const expires = Date.now() + 3600000; // 1 hour from now
                        
                        await db.query('UPDATE users SET reset_token = ?, reset_token_expires = ? WHERE email = ?', [token, expires, email]);

                        // Send Email
                        const transporter = nodemailer.createTransport({
                            host: process.env.SMTP_HOST,
                            port: parseInt(process.env.SMTP_PORT),
                            secure: process.env.SMTP_SECURE === 'true',
                            auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
                        });

                        const resetLink = `http://${req.headers.host}/reset-password?token=${token}`;
                        
                        await transporter.sendMail({
                            from: `"JS Security Admin" <${process.env.SMTP_USER}>`,
                            to: email,
                            subject: 'Password Reset Request',
                            text: `You requested a password reset. Click the link below to reset your password:\n\n${resetLink}\n\nThis link expires in 1 hour.`
                        });
                        console.log(`Reset link sent to ${email}`);
                    }
                } catch (err) {
                    console.error('Forgot password error:', err);
                }
                
                res.writeHead(302, { 'Location': '/login?msg=reset_sent' });
                res.end();
                return;
            }

            // --- RESET PASSWORD LOGIC ---
            if (pathname === '/reset-password') {
                const token = formData.get('token');
                const newPassword = formData.get('password');

                const [rows] = await db.query('SELECT * FROM users WHERE reset_token = ?', [token]);
                
                if (rows.length > 0 && Date.now() < rows[0].reset_token_expires) {
                    const hashedPassword = await bcrypt.hash(newPassword, 10);
                    await db.query('UPDATE users SET password = ?, reset_token = NULL, reset_token_expires = NULL WHERE id = ?', [hashedPassword, rows[0].id]);
                    res.writeHead(302, { 'Location': '/login?msg=password_reset' });
                } else {
                    res.writeHead(302, { 'Location': '/login?error=invalid_token' });
                }
                res.end();
                return;
            }

            // --- CONTACT FORM LOGIC ---
            const name = formData.get('name');
            const email = formData.get('email');
            const business = formData.get('business') || 'N/A';
            const phone = formData.get('phone') || 'N/A';
            const serviceType = formData.get('service-type') || 'N/A';
            const message = formData.get('message');

            // Configure the email transporter (Gmail)
            const transporter = nodemailer.createTransport({
                host: process.env.SMTP_HOST,
                port: parseInt(process.env.SMTP_PORT),
                secure: process.env.SMTP_SECURE === 'true',
                auth: {
                    user: process.env.MAIL_USERNAME,
                    pass: process.env.MAIL_PASSWORD
                }
            });

            const mailOptions = {
                from: `"Contact Request - L & J Integrated Security" <${process.env.SMTP_USER}>`, // Sender address
               
                to: 'ljservices@outlook.com.au', // List of receivers
                replyTo: email, // Allow you to reply directly to the customer
                subject: `New Enquiry from ${name} - ${serviceType}`,
                text: `Name: ${name}\nBusiness: ${business}\nEmail: ${email}\nPhone: ${phone}\nService: ${serviceType}\n\nMessage:\n${message}`
            };

            const userConfirmationOptions = {
                from: `"L & J Integrated Security" <${process.env.SMTP_USER}>`,
                to: email,
                subject: 'We have received your enquiry',
                text: `Hi ${name},\n\nThank you for contacting L & J Integrated Security. We have received your enquiry regarding ${serviceType} and will get back to you shortly.\n\nBest regards,\nThe L & J Security Team`
            };

            try {
                await transporter.sendMail(mailOptions);
                
                // Send confirmation to user (attempt only)
                try {
                    await transporter.sendMail(userConfirmationOptions);
                    console.log('Confirmation email sent successfully');
                } catch (confError) {
                    console.error('Error sending confirmation email:', confError);
                }
                
                console.log('Enquiry email sent successfully');
                
                // Check if client expects JSON (AJAX request)
                if (pathname === '/api/contact' || (req.headers.accept && req.headers.accept.includes('application/json'))) {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: true }));
                } else {
                    // Redirect back to contact page with success query param
                    res.writeHead(302, { 'Location': '/contact?status=success' });
                    res.end();
                }
            } catch (error) {
                console.error('Error sending email:', error);
                if (pathname === '/api/contact' || (req.headers.accept && req.headers.accept.includes('application/json'))) {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Error sending email' }));
                } else {
                    res.writeHead(500, { 'Content-Type': 'text/html' });
                    res.end('<h1>Error sending email</h1><p>Please try again later or call us directly.</p>');
                }
            }
        });
        return;
    }

    // --- LOGOUT LOGIC ---
    if (pathname === '/logout') {
        const cookies = parseCookies(req);
        if (cookies.session_id) {
            sessions.delete(cookies.session_id);
        }
        // Clear cookie
        res.writeHead(302, { 'Location': '/login', 'Set-Cookie': 'session_id=; HttpOnly; Path=/; Max-Age=0' });
        res.end();
        return;
    }

    // --- PROTECT DASHBOARD ---
    if (pathname === '/dashboard') {
        const cookies = parseCookies(req);
        const session = sessions.get(cookies.session_id);

        // If no session or session expired
        if (!session || Date.now() > session.expires) {
            res.writeHead(302, { 'Location': '/login' });
            res.end();
            return;
        }
    }

    serveStaticFile(req, res);
});

function parseCookies(request) {
    const list = {};
    const rc = request.headers.cookie;
    rc && rc.split(';').forEach(cookie => {
        const parts = cookie.split('=');
        list[parts.shift().trim()] = decodeURIComponent(parts.join('='));
    });
    return list;
}

function serveStaticFile(req, res) {
    // Parse URL to handle query strings correctly
    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    // Decode pathname to handle spaces or special characters in filenames
    let pathname = decodeURIComponent(parsedUrl.pathname);

    // Handle trailing slash: redirect to non-trailing slash (unless it's root)
    if (pathname.length > 1 && pathname.endsWith('/')) {
        res.writeHead(301, { 'Location': pathname.slice(0, -1) });
        res.end();
        return;
    }

    // Redirect .html to extensionless (canonical URL)
    if (pathname.endsWith('.html')) {
        const newPath = pathname === '/index.html' ? '/' : pathname.slice(0, -5);
        res.writeHead(301, { 'Location': newPath });
        res.end();
        return;
    }

    // Default to index.html if root is requested
    if (pathname === '/') {
        pathname = '/index.html';
    }

    // Construct absolute file path
    // Remove leading slash to ensure path.join treats it as relative to __dirname
    const safePath = pathname.startsWith('/') ? pathname.slice(1) : pathname;
    let filePath = path.join(__dirname, safePath);
    let extname = path.extname(filePath).toLowerCase();

    // If no extension, assume .html
    if (!extname) {
        filePath += '.html';
        extname = '.html';
    }

    const contentType = mimeTypes[extname] || 'application/octet-stream';

    fs.readFile(filePath, (error, content) => {
        if (error) {
            if (error.code === 'ENOENT') {
                console.log(`File not found: ${filePath}`);
                res.writeHead(404, { 'Content-Type': 'text/html' });
                res.end('<h1>404 Not Found</h1><p>The page you requested does not exist.</p>', 'utf-8');
            } else {
                res.writeHead(500);
                res.end(`Server Error: ${error.code}`, 'utf-8');
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        }
    });
}

server.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}/`);
    console.log('Press Ctrl+C to stop.');

    // Test Database Connection
    db.query('SELECT 1')
        .then(() => console.log('MySQL Database connected successfully.'))
        .catch(err => console.error('MySQL Database connection failed:', err));
});