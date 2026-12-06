Въпроси от интервюта:\



Дриймикс:
@Transactional кп
Какво е Спринг защо се ползва
Какво е DI
Bean
Какви връзки знам (каза релации ама да)
какво е индекс
каква е разликата между @Component @Repository и тн реално всички създават бийнове по-скоро е улеснение за нас какво реално трябва да прави тоя бийн
какво е Бийн 
как се реализира много към много 
разлика между обект и клас
задачи:
 1)	да се направи клас медиана или нещо такова в който има масив и да имам функция за намиране на медианата
	масива трябва да е сортиран 
	да се напише и функ за добавяне на елемент в масива 
2)  много зле описана задача: имам два класададени единия имплементира един интерфейст над другия също има интерфейс който не е имплементиран никъде 
общо взето единия е скенер другия лейбъл и скенера имплементира интерфейс скенер който май имаше функция scan() и идеята е че трябва да дисплейна в лейбъла това което е сканирано от скенера. много смотана беше 
над лейбъла имаше интерфейс който нз как се казваше и имаше метод read()


Дриймикс избираема:

1 към много връзка - къде седи foreign key -> където са многото (Team, Racer -> Racer tablicata ima TeamID)

какво е JPA репозитори
мърдж вс рибейс
какво е спринг бийн
layer architecture
ломбок
депендънси -> мейвън

codedex

EGT:
Каква е разликата м/у интерфейс и абстрактен клас?
И от двете не можеш да създадеш обект, интерфейса се имплементира(implements), а абстрактния клас се екстендва(extends)
Каква е най-основната разлика при наследяване м/у с++ и джава?
Множествено наследяване. В Java не можеш да наследиш 2 класа, в С++ можеш (Диамантен проблем)
А можеш ли да наследиш няколко интерфейса? - Да
При наследяването как може да достъпим всички наследени методи/данни от класа - как? (Не съм сигурна дали така ми зададоха въпроса точно) Има една специфична думичка, коя е? 
super
Какво е MVC (Model-View Controller)?
Добре имаш 3те слоя, а как свързваш базите с тях?
Hibernate 
Какво е @Autowired?
автоматично DI (Dependency injection)
позволява да вкарваш бийнове на ниво поле (field injection,не се препоръчва), ниво конструктор(constructor injection, най-добре), ниво сетър (setter injection)
Какво според теб е web server и как го разбираш? (Не помня точно за това ли ме питаха ама думата беше web нещо хд)
Какво е overriding?
Какво е дефолтен конструктор?
Какво е Dependency injection?
Начин за постигане на IoC
Позволява да превърнеш нормален Java class, в такъв, който се управлява автоматично
когато декларираш зависимост (@Autowired private MitkoService service; -> IoC container -> get MitkoService Bean instance -> return -> inject into class), контейнера автоматично инжектира инстанция на тази зависимост в класа, който си му дал да управлява
Какво от базите сте изучавали в уни? Какви обекти знам в базите от данни?  
тригери, заявки, функции, изгледи, индекси
Какво е тригер?
Заявка,която се изпълнява при изпълнението на друга заявка 
Добре де ние освен че можем в бизнес логиката да пишем тази условия/заявки да се изпълняват при дадено действие можем и с тригери да го правим, защо не го правим така? Какъв е проблема?
???
Какви видове връзки м/у таблици познавам?
Uni-directional, Bi-directional im Hibernate
@ManyToOne, @OneToOne, @ManyToMany
А без @ManyToMany как можеш да направиш много към много връзка?
Междинна таблица, съдържаща ключовете в себе си
Какво е REST? 
Разделение на клиент и сървър => промените по сървъра са независими от клиента и обратно (стига формата на съобщенията да е един и същ)
Aрхитектура, при която клиента изпраща заявки за достъпване, модифициране на ресурси към сървъра, а сървъра връща отговор
Каква е разликата м/у ArrayList и LinkedList и какво си представям като ги чуя? 
Арейлиста - представя се като последователност от кутийки в един блок от памет - всички елементи се запазват на последователни адреси в паметта
+достъпване по индекс - константно време
+махане на елемент на индекс - константно
+добавяне на елемент на индекс 
LinkedList - отделни кутийки, всяка пазейки стойност и референция към следваща (+предишна евентуално) кутийка.; В общия случай не се запазват на последователни позиции в паметта, а и няма нужда
добавяне накрая - константно
изтриване на първи - константно
търсене на елемент - линейно
добавяне на произв. позиция - линейно
използва се за Stack, Queue, Dequeue!!!
		

Как се случва вмъкването на елемент и при двете?
Как си представяш HashMap<K,V,>?
масив от свързани списъци е имплементацията
едно ентри в мапа представлява наредена двойка ключ стойност
Може ли да се промени хеш функцията?
очевидно хД 
LinkedList интерфейс ли е или? 
Не, имплементация
Добре List, ArrayList са от Collection - какво още знаеш, че е от там и кое не е?
Set
Queue
Dequeue
LinkedList
Array
При ArrayList какво се случва отдолу като ресайзваме ArrayList-а? С колко се увеличава? 
Обикновено има два подхода за рисайз - x2, +1
За арейЛиста - х2
Какви видове stream() знам?
filter
map
forEach
collect
findFirst
findAny
reduce
sorted
count
distinct
Какви видове exception-и знам и какви видове има?
Checked (Compile-Time Exception) 
Dev should take care of them, they are not to be ignored
 Unchecked (Runtime-Time)
thrown during the execution of the app
От интерфейс може ли да се направи обект - Не? А от абстрактен клас - Не?
Сещаш ли се за момент в който си се чувствала много щастлива и удовлетворена от някаква свършена трудна задача? Как се справи? Какво направи за да решиш задачата?
Как си представяш първият ти месец във фирмата?


SAP:
SOLID принципи? Примери?
Single Responsibility - всеки клас отговаря семантично за точно 1 нещо
Open-Closed - всеки клас трябва да е отворен за разширение и затворен за модификация
Liskov Substitution - всеки суперклас трябва да може да бъде заместен с произволен наследник без това да чупи правилното изпълнение на програмата (напр. клас Правоъгълник не може да бъде заместен от клас Квадрат (частен случай на правоъгълник), защото квадрата изисква височината и широчината да са еднакви => можем да получим неочаквано поведение)
Interface Segregation - клиента не трябва да е принуден да имплементира методи, които не му трябват (в такъв случай разпадаме интърфейса на различни интърфейси, така че  клиента да получи само това, от което има нужда)
Dependency Inversion - не трябва да зависим от конкретики (конкретни класове), а от абстракции (абстрактни класове, интърфейси)
Как работи Binary search и каква е сложността му?
логаритмична
всеки път взима елемента, който стои на средния индекс на масива
масива трябва да е сортиран задължително, за да работи коректно

Pros:
Каква е разликата между public и protected?
protected (a.k.a package private) - видимо за всички в същия пакет и подкласовете на класа в други пакети
public - видимо за цялото приложение


DXC:
Какво са транзакции в БД?
Как осъществяваме връзка Много към 1 в базата от данни?
Външен ключ в таблицата от страната на многото
Какви видове JOIN познаваш и каква е разликата им?
Какво е Cascade?
Как намираш средата на две числа? т.е. например имаш 3 и 10, коя е средата? 
(a+b)/2 
DXC Italian Ministry of Education interview:
Как работи REST контролера?
Взима данните, обработени от сървиса и ги качва на някакъв уеб адрес, като указва кой и как може да достъпи тези ресурси
Служи за фасада между сървиса и клиента
Dreamix:
Какво е final в Java?
Ключова дума, чрез която указваме, че обектът/променливата, която сме маркирали с нея, не подлежи на промяна



Какво е default?
access modifier (на бг не знам как е), прави маркираното с него поле,обект видимо за всички класове в същия пакет
Разликата с protected е, че protected позволява на подкласовете също да имат достъп, а дефолт се интересува само дали е в същия пакет
Диамантен проблем?
OOП принципи
Капсулация
Абстракция
Наследяване
Полиморфизъм 


Finbryte:

osnovni ponqtiq 
java:

core java 
malko za spring
kak moga da naprawq taka che edna operacia da ne se zabavi
аsinhronno programirane
css

дизайн патерни - изброй и обясни
ексепшъни - какви има, какво знаеш за тях
как работи рест
какво е уеб приложение
защо имаме фронтенд и бекенд, защо не всичко е във фронтенда
MVC какво е, и в контекства на реално приложение кое какво 
механизми на спринг 
какъв е целия поток на информация в РЕСТ приложение
Какво е ДТО
какво е енъм 
@Async
полиморфизъм, солид, ооп
как да направим ендпойнт
как работи рест
какви видове http заявки има
каква е разликата м/у pach i put
защо е създаден спринг и как е създаден, какви модули има в спринг
какво е мейвън
как постигаме различни среди за разработка чрез мейвън и чрез спринг
какви тагове знаеш за хтмл html
div kakvo e
защо съществува div 
от какво се състои един таг
какви са таговете за имплементиране на таблица в html

css различни видове селектори
какво е ако кажа .а.b{} и някакъв блок от стилове какво ще се случи -> tozi stil ще се приложи само на двата класа, а какво става ако имаме спейс м/у двете .а .б

кои са трите технологии които браузъра разбира -> 
какво е сингъл пейдж апликация и как работи
кои са основните елементи на едно енгулар приложение
какво е компонент в енгулар
кои са 3те основни части на един компонент
как предаваме данни от един компонент на друг компонент
каква е разликата м/у нормален хтмл файл и енгулар хтмл файл и кои са нещата които могат да се ползват в него
какво са директиви в енгулар
дай примери за директиви
two way binding 
имаме ли елсе като директива - не
как постигаме елсе функционалност в енгулар хтмл файл
защо имаме компоненти в енгулар
защо не можеш да постигнеш аутентикация и ауторизация във фронтенда?

начини на отразяване на промени на схемата на базата от данни
какво е транзакция
как тече потока на данни в приложението - обясняваш всеки слой какво се случва как се прави и какво
механизъм на спринг за мапване на обекти
начини за обхождане на колекции
ако имаме форийч как го правиш да не подаваш експлицитно типа - вар
различни методи от джава стрийм апи
защо базите от данни са оптимизирани за търсене
трай кеч - как работи, защо го има, видове трай кеч
на какво слагаме аксес модифайер на един клас
различни видове дипендъси инджекшън и разликите, кое кога се ползва
билдър патърн кога се ползва и защо
диамантен проблем
как работи инвършън оф контрол и да обясниш че спринг работи в бийнове
какво е бийн и различните сколпове
какво печелиш от спринг
мейвън централ
какво е джар файл
защо са ни интерфейси



задачи:
за библиотека която има книги които имат автори и потребители на библиотеката да се направи схема на базата от данни
zaqvka - da izkaram aвтора с най-много книги

zadachi: algoritmi
1) kolekcia ot chisla kak shte namerish nai golqmoto proizvedenie
2) da namerq nad dylgiq podstring kojto e palindrom v string  

сложности, как може да се оптимизира!!! 
при оптимизация плащаме цената за памет


ЗА ВСЕКИ ВЪПРОС -> КАКВО, ЗАЩО, КОГА!!!

Допълнителни въпроси:

Design patterns (най-честите в спринг): 
Factory DP
имаме клас Фабрика, която в себе си има метод за създаване на даден обект (полезно, когато искаме да създаваме различни конфигурации на даден обект за различни контекстове)
Builder DP
патърн, по който постепенно сглабяме даден обект (“тухла по тухла”)
Singleton DP
една инстанция на даден обект, която се споделя от цялата апликация
Proxy DP
прокси = посредник
клас, който управлява достъпа до друг клас
Template DP
Много от писания код е бойлерплейт, следователно можем да правим такива “шаблонни” класове, които вкл. в себе си този код
Какво е Bean in Spring
Бобче е специален клас в Java Spring, чиито life cycle се управлява от Spring IoC контейнера
Различни Bean Scopes
Singleton (By default)
една споделена инстанция на класа за цялото приложение
Prototype
за всяко създаване на бобчето се използва нова инстанция
Request
за всеки HTTP рикуест към приложението имаме нова инстанция
Session
инициализираме бобчето, а когато HTTP сесията на приложението прикл, тогава прикл. и живота му
Global Session
живота на бобчето е обвързан с живота на глобалната HTTP сесия

Halo DX:
Как работи кеширането
На кое ниво се слага кеширането
Защо избрахте кеширане
Кое кеширане избрахте и кой тип конфигуриране
Какво са изгледи в БД?
Какви тестове имаме?
Когато нямаме време какъв тест ползваме?
Ако имаш проект и ти трябва да решиш каква база да ползваш, как ще го решиш?
Как се справяш с управлението на паметта в джава?
Как работи garbage collector-a
Кога имаме мултитрединг в Спринг
Как оптимизираме някаква заявка към базата от данни
Сложности на СД (тия въпроси бяха по време на задачата)
Архитектура на БД на задачата
Как имплементираш релациите в БД 
Проблеми с инфраструктурата на приложенията => Контейнеризация (Казах докер и питаха правил ли си го и аз казах не) => Докер (тези са едно и също реално, просто искаха да се стигне до докер) - не казах нищо
Абстрактни класове + Полиморфизъм (пак по време на задачата го разбраха докато обяснявам)


Example questions: 
1. Can you describe your experience with Java and how you have used it in your previous roles? 
2. Can you explain a project where you actively participated in the full development lifecycle of a digital solution platform based on MicroService architecture? 
3. Do you have experience with Angular-based front-end development? If so, could you provide an example of a project you worked on?
 4. Have you ever been involved in architecture discussions and implementation at all layers (web, REST API, security)?
 5. Could you provide an example where you used the latest development techniques such as pair programming, TDD, code reviews, pull-requests?
 6. Have you worked with BitBucket, Bamboo, Jira, Confluence or similar development tools? 
7. Can you detail your experience with TS, ES6, CSS3, and HTML5? 
8. Have you used or do you have knowledge about NodeJs or Security protocols such as OAuth, OIDC, JWT? 
9. Could you describe a situation where you had to set up styling standards, guidelines, and best practices? 
10. How would you rate your English proficiency and have you ever worked in an international or multicultural team?

Luxoft: Dari
binary search describe
difference between inheritance and composition
IoC what is it
difference between stack and queue
if i have a table which queries are very slow and someone suggests to add an index is it okay if i add indexes to every column? obv no 
what annotations i know in spring
have i worked with threads and runnable? said no explained a lil and that was it
have you used messaging services like kafka rabitdb and so on 



ZUHLKE DARI:
how do the annotations work in the back - reflection?? the annotations of spring i mean without reflection it wont be possible to initialize the beans or smth like that
checked unchecked exceptions - to learn more!!!!
the deletion to a random place of an arraylist and linked list - if we delete an element inside the arraylist it needs to be initialized from scratch which is very costly
why is string immutable 
design patterns - just to list them
difference between dependency injection and inversion of control
difference between steak and heap
how has java changed from java 8 to java 21 - malko iskashe da mi se zaqde che java 8 ne e tolkowa legacy i nqma tolkowa razlika - neshto kaza za stream-ovete che e nai-sushtestwenata razlika
what does final do to a variable, method and class 
where will a primitive type be stored inside the memory - stack if it is inside a method 
optional kakwo e
kakwoe stackoverflow kakwo stava kato stane

Zhulke второ техническо:
доста по-общо и лесно откъм бекенд - какво съм ползвала, какво съм работила, как бих имплементирала едно апи
какви http рикуести знам - OPTIONS?? какво прави опшънс
какво е Hibarnate
какво знам за liquibase
кога се изпълняват changelog-овете - по време на деплой, може ли по някое друго време или нещо такова - може да се изключват различни чейнджсетове или чейнджлогове някви ей такива
какво знам за CI/CD само дженкинс ли съм ползвала
много наблягаха на какво съм си написала в CV-то
ползвала ли съм месиджинг тулове Rabbitmq и др
имаше въпроси за фронтенд 
what is eventloop
difference between var let const
asynchronous, what is it, how is it implemented in the back
javascript vs typescript
can they be types in javascript
can you run typescript directly in the frontend - no it is compiled to javascript or smth like that because javascript is a compiletime language or smth 
different types in typescript 
primitive vs referent types in javascript
task: 20 mins to draw a uml diagram for system design and explain why i chose such and such approach

TASKS

DXC: Итеративно решение на задачата за Фибоначи.

PROS:
Interview Problem 
A "journey" is a sequence of flights (at least one). Example: SOF-BRU-LON-NYC. A journey can be broken into one or more "tickets", such that a ticket can contain one or more sequential flights. For example the above journey can be broken into tickets in the following ways:
breakup 1:
·   	ticket 1 - SOF-BRU-LON-NYC
breakup 2:
·   	ticket 1 - SOF-BRU-LON
·   	ticket 2 - LON-NYC
breakup 3:
·   	ticket 1 - SOF-BRU
·   	ticket 2 - BRU-LON-NYC
breakup 4:
·   	ticket 1 - SOF-BRU
·   	ticket 2 - BRU-LON
·   	ticket 3 - LON-NYC

Provide a code snippet(in a language by your choice) that given a number of flights N generates all possible breakups of a journey with N flights into tickets.
A breakup consists of the indices of the flights that comprise the ticket. For the above example: 
Input N=3

Output
Breakup 1
·   	0 1 2
Breakup 2
·   	0 1
·   	2
Breakup 3
·   	0
·   	1 2
Breakup 4
·   	0
·   	1
·   	2


SAP:

-- Imagine that we have 3 tables: 
--   Books(id: Number (PK) , name: char, publish_date:Date, copies_sold:Number), 
--   Authors (id: Number (PK),name:char, birthYear:Number), 
--   Books2Authors (id: Number (PK), ref2Books: Number, ref2Authors:Number). 
-- Write down a request to fetch the author with the maximum total number of books sold


//Implement a method that takes a sentence as input, counts the frequency of each word in 
// the sentence and returns a string containing all the words with their respective quantity 
// Example 
// Input: "The more you practice the more you improve and succeed"
// Output: "The-1 more-2 you-2 practice-1 the-1 improve-1 and-1 succeed-1"


EGT:
Цел на заданието Да се създаде приложение фасада (наричано GATEWAY), което да предоставя данни за валути на различен тип клиенти.
 Схема Следната диаграма илюстрира инфраструктурата на приложението


 
Функционална спецификация
 Системата се състои от следните компоненти:
1. Събира текущи данни за валутите, предоставяни от https://fixer.io[SD1] /, които съхранява в релационна база данни. Обновяването на данните трябва да се случва на предефиниран интервал от време, посредством конфигурация [SD2] 
2. Предоставя две публични REST API за външни сервизи EXT_SERVICE_1 и EXT_SERVICE_2 работещи съответно с Content-type application/json [SD3] и application/xml[SD4] . Връщаната информация съдържа данни от fixer.io, като структурата на респонса е по твой избор, но в съответствие с Content-type поддържан от външния сервиз. Следват подробности и примери:
JSON API: Поддържа два ендпойнта, които приемат следните POST рикуести: /json_api/current { "requestId": "b89577fe-8c37-4962-8af3-7cb89a245160", "timestamp": 1586335186721, // UTC "client": "1234", “currency”:”EUR” } Обработката на този рикуест изисква проверка за дублиране на рикуест с даденото id. В случай на дублиране системата връща грешка. Полето client, идентифицира краен клиент. При нормално изпълнение на рикуеста, респонса съдържа последните постъпили в системата данни за съответната валута /json_api/history { "requestId": "b89577fe-8c37-4962-8af3-7cb89a24q909", "timestamp": 1586335186721, "client": "1234", “currency”:”EUR”, "period": 24 } Този рикуест изисква отново проверка за дублиране на рикуест. Респонса съдържа списък с натрупаните данни, за съответната валута през зададения период. Времевия интервал се интерпретира като часове и е цяло число.
XML API: Предоставя единствен ендпойнт за пост рикуести, които могат да са в следния формат: /xml_api/command: - За текущи данни EUR - Статистика за период Атрибутът id в тага command, идентифицира уникално рикуеста. Атрибутът consumer, да се интерпретира като ид на краен потребител. Проверка за дублиране на рикуести също трябва да се имплементира
. 3. Да събира унифицирана статистическа информация (service name/id - EXT_SERVICE_Х, request id, time (UTC), end client id) в релационна база данни, относно постъпилите рикуести oт EXT_SERVICE_1 и EXT_SERVICE_2
 
Технологичен стек Разполагаш е Java 8+, Spring boot 2.4+, Hibernate, Postgres[SD5] /MySQL, Maven. Напълно приемливо е да използваш Hibernate за генериране на дб схема. Особено важно е да използваш максимално възможностите, които предоставя Spring, т.е. да не включваш странични библиотеки, ако Spring предоставя решение. Също така се възползвай максимално от Spring booт starter библиотеките. Изисква се да осигуриш достъп до git репозитори по твой избор.

Halo DX:
//vending machine which returns some change
//product - barcode,price,qty
// money, product barcode -> money is enough to buy the product, check if there is such product
		//throw Exception ("Insuficient money")
		//if we ave qty && have money -> qty--
		
		//productInfo -> Product
		//
Map<String, Queue<Product>> products;		
Double currentMoney;
VendingMachResponse buyProduct(Double moneyAmount, String code) {
	if(!barcode.isBlank()){
		Product productFound = products.get(code);
	}
}
/. VendingMachResponse {
	Product p;
	Double changeAMmount;
}
Product
Code varchar(4) primary key,
price decimal not null,
sn varchar not null,
foreign key(sn) values vending()
//foreign key to productQueue

ProductQueue
code 

VendingMachine
SN varchar primary key
currentMoney decimal not null
 Efbet
 ● Stack vs queue, which you can use to reverse a string
 ● какво е ацикличен граф
 ● Какви са начините за обхождане на дърво
 ● Кой Джава интерфейс можем да ползваме за колекция, в която да добавяш и в края и в началото
 ● Кой е основния клас в Джава- object
 ● Какви методи има object
 ● Защо имплементираме/овъррайдваме equals и hashcode заедно
 ● Какво е immutable object как ко имплементираме и каква е добавената стойност.
 ● Какво е hibernate session
 ● Какви са видовете кеширане в hibernate
 ● Какво е race condition, как да го разрешим- synchronized, volatile, atomic integer
 ● Какво е CQRS
 ● Каква е ползата от dependency injection
 ● Как се декларира биин в спринг
 ● Какви видове биинове има в спринг- singleton(default), prototype, request, session, application
 ● Какво е транзакция
 ● Какво е distributed transaction
 ● Как се прави транзакция в спринт
 ● Какви параметри има @transactional- isolation, propagation, transaction manager
 ● Как се имплементация @transactional в спринт- с прокси
 ● Какво друго в спринт е имплементирано с прокси- cachable
 ● Ако едно sql query е бавно как го анализираме
 ● Sql-table cars(make, midel, year), find years when bmw have more than 3 models
 ● Reverse string without using data structure
 ○ public class StringReverser 

Trading212 Prescreening (Веско - middle java)
Какво е индекс в базата данни и как се използва
Избери си 3 дизайн патърна и ги опиши и как би ги използвал
Какво е memory leak
Какво са race conditions
Какво е транзакция, нейните основни свойства и кои са нивата на изолация на транзакция
Какво е CDN

EGT Digital (Веско - middle java)
Как работи hashmap-a и как е полезен
Дай пример за добра hash функция
Какво за теб е качествен код и кои дизайн патърни би използвал
Използвал ли си builder и как работи
Какво е spring bean - там съответно аз започнах да разказвам първо какво е spring за да имат контекст
Какво е dependency injection
Как работи @Transactional
Какви propagation levels знаеш - тук само съм обяснявал какво представлява с примери, не съм изброявал
Някакъв много непознат REST акроним ми дадоха
Кои методи на REST знаеш
Какво е идемпотентност и кои операции са идемпотентни
Security как бих подходил и каква е разликата между симетрично и асиметрично криптиране
DB как работят индексите и защо не индексираме всичко
Какво знаеш за ACID
Race conditions, deadlocks, livelocks - какво са как решаваш проблема
Как би подходил ако сървъра има проблем - случая искаха да се сетя за @Retryable, @Recover

 Revolut
 ● Can two objects be different if the hashcodes are the same
 ● Cqrs
 ● Java concurrency- what are some elements (features, threads, executor pools, locking, semaphors, synchronyzed) what problems can you name ( race condition)
 ● What data structures are used for indexes in relational databases
 ● Transaction isolation- serialization, read committed…
 ● Каква е най-лошата сложност при търсенето по ключ в хеш мар- средно е О(1) защото директно отиваме на позицията на хеша. Най лошия вариант е О(n) ако всички ключове са на една хеш позиция и трябва да се обходи целия бъкет
 ● Възможно ли е два обекта да има един и същи хеш код но да не са equal

NEXO
What are all types of web authentication
 ● Howtodistinct list without loop or stream or if
 ● Whatarethe types of database locks
 ● Whatkind of secrets there are in kubernetes
 ○ https://kubernetes.io/docs/concepts/configuration/secret/#secret-types
 ● Httpmethods, headers, path var, request params,
 ● Howtochange api version
 ● Httpvs https
 ● Dependency injection In spring
 ● Set, array list, linked list
 ● Howconcurrent hash map works
 ● List all concurrent collections
 ● Threads all, why we have to create thread pool
 ● Whatareindexes, partition, relations 1 to 1 etc., normalization,
 ● Withwhat structure indexes work underneath
 ● Ifwehave acomposite key can we search by only one of the keys
 ● Whywehavediamond problem in last Java versions
 ● Whataremarker methods, without methods
 ● Whathappens when thread sleep(0)
 ● Parallelism vs concurrency
 ● Design patterns
 ● Gitpull vs fetch
 ● Dependency injection vs ioc

luxoft task: 
you have an int[] numbers = {12,15,26, 56,15,12}

print the duplicates in reverse




